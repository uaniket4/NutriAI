import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const firstUserToken = process.env.SUPABASE_TEST_USER_ACCESS_TOKEN;
const secondUserToken = process.env.SUPABASE_TEST_SECOND_USER_ACCESS_TOKEN;
const allowUserCreation = process.env.SUPABASE_TEST_ALLOW_SIGNUP === 'true';
const integration = describe.skipIf(!url || !anonKey || !allowUserCreation);
const authenticatedIntegration = describe.skipIf(
  !url || !anonKey || !firstUserToken || !secondUserToken,
);

function createTestStorage() {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
  };
}

function createAuthenticatedClient(accessToken: string): SupabaseClient {
  return createClient(url!, anonKey!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

integration('food recognition quota RPC authentication and idempotency', () => {
  let user: SupabaseClient;

  beforeAll(async () => {
    user = createClient(url!, anonKey!, {
      auth: {
        storage: createTestStorage(),
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { error, data } = await user.auth.signUp({
      email: `nutriai-recognition-${randomUUID()}@example.test`,
      password: `Test-${randomUUID()}-9`,
      options: { data: { display_name: 'Recognition test' } },
    });
    if (error) throw error;
    if (!data.session) {
      throw new Error('Local Supabase email confirmation must be disabled for the integration test project.');
    }
  }, 30_000);

  it('requires authentication, blocks direct reads and writes, deduplicates IDs, and caps a UTC day at two', async () => {
    const unauthenticated = createClient(url!, anonKey!);
    const unauthenticatedClaim = await unauthenticated.rpc('claim_food_recognition', {
      p_request_id: randomUUID(),
    });
    expect(unauthenticatedClaim.error?.code).toBe('42501');

    const { error: readError } = await user
      .from('food_recognition_daily_usage')
      .select('*');
    expect(readError?.code).toBe('42501');

    const { error: writeError } = await user
      .from('food_recognition_daily_usage')
      .insert({
        user_id: randomUUID(),
        usage_date: new Date().toISOString().slice(0, 10),
        request_count: 1,
        request_ids: [randomUUID()],
      });
    expect(writeError?.code).toBe('42501');

    const requestIds = [randomUUID(), randomUUID(), randomUUID()];
    const attempts = await Promise.all(requestIds.map((p_request_id) => (
      user.rpc('claim_food_recognition', { p_request_id })
    )));
    expect(attempts.every((result) => result.error === null)).toBe(true);
    expect(attempts.map((result) => result.data).sort()).toEqual(['accepted', 'accepted', 'limit']);

    const acceptedId = requestIds[attempts.findIndex((result) => result.data === 'accepted')];
    const duplicate = await user.rpc('claim_food_recognition', { p_request_id: acceptedId });
    expect(duplicate.error).toBeNull();
    expect(duplicate.data).toBe('duplicate');

    const otherUser = createClient(url!, anonKey!, {
      auth: {
        storage: createTestStorage(),
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { error: otherUserError, data: otherUserData } = await otherUser.auth.signUp({
      email: `nutriai-recognition-${randomUUID()}@example.test`,
      password: `Test-${randomUUID()}-9`,
      options: { data: { display_name: 'Recognition isolation test' } },
    });
    if (otherUserError) throw otherUserError;
    if (!otherUserData.session) {
      throw new Error('Local Supabase email confirmation must be disabled for the integration test project.');
    }

    const sharedRequestId = acceptedId;
    const otherUserSharedClaim = await otherUser.rpc('claim_food_recognition', {
      p_request_id: sharedRequestId,
    });
    expect(otherUserSharedClaim.error).toBeNull();
    expect(otherUserSharedClaim.data).toBe('accepted');

    const otherUserRemainingClaims = await Promise.all([
      otherUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
      otherUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
    ]);
    expect(otherUserRemainingClaims.map((result) => result.data).sort()).toEqual(['accepted', 'limit']);
  });
});

authenticatedIntegration('food recognition quota isolates authenticated production test users', () => {
  it('enforces access, concurrent limits, retries, and per-user isolation', async () => {
    const firstUser = createAuthenticatedClient(firstUserToken!);
    const secondUser = createAuthenticatedClient(secondUserToken!);
    const unauthenticated = createClient(url!, anonKey!);

    const unauthenticatedClaim = await unauthenticated.rpc('claim_food_recognition', {
      p_request_id: randomUUID(),
    });
    expect(unauthenticatedClaim.error?.code).toBe('42501');

    const { error: readError } = await firstUser
      .from('food_recognition_daily_usage')
      .select('*');
    expect(readError?.code).toBe('42501');

    const { error: writeError } = await firstUser
      .from('food_recognition_daily_usage')
      .insert({
        user_id: randomUUID(),
        usage_date: new Date().toISOString().slice(0, 10),
        request_count: 1,
        request_ids: [randomUUID()],
      });
    expect(writeError?.code).toBe('42501');

    const sharedRequestId = randomUUID();
    const firstUserInitialClaim = await firstUser.rpc('claim_food_recognition', {
      p_request_id: sharedRequestId,
    });
    expect(firstUserInitialClaim.error).toBeNull();
    expect(firstUserInitialClaim.data).toBe('accepted');

    const firstUserConcurrentClaims = await Promise.all([
      firstUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
      firstUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
    ]);
    expect(firstUserConcurrentClaims.map((result) => result.data).sort()).toEqual(['accepted', 'limit']);

    const retry = await firstUser.rpc('claim_food_recognition', {
      p_request_id: sharedRequestId,
    });
    expect(retry.error).toBeNull();
    expect(retry.data).toBe('duplicate');

    const secondUserSharedClaim = await secondUser.rpc('claim_food_recognition', {
      p_request_id: sharedRequestId,
    });
    expect(secondUserSharedClaim.error).toBeNull();
    expect(secondUserSharedClaim.data).toBe('accepted');

    const secondUserRemainingClaims = await Promise.all([
      secondUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
      secondUser.rpc('claim_food_recognition', { p_request_id: randomUUID() }),
    ]);
    expect(secondUserRemainingClaims.map((result) => result.data).sort()).toEqual(['accepted', 'limit']);
  });
});
