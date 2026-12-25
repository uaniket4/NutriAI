import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs against a real Supabase (local stack or staging) when
// SUPABASE_TEST_URL / SUPABASE_TEST_ANON_KEY / SUPABASE_TEST_SERVICE_ROLE_KEY
// are set; skipped otherwise, matching the other *.integration.test.ts files.
//
// These tests prove the attempt cap against the live schema: every accepted
// claim increments attempt_count, scan refunds (release_food_recognition)
// never refund attempts, and the cap rejects with 'attempt_limit' while
// scans remain.

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const integration = describe.skipIf(!url || !anonKey || !serviceRoleKey);

const FINGERPRINT = 'a'.repeat(64);

function createTestStorage() {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
  };
}

async function signUp(prefix: string) {
  const supabase = createClient(url!, anonKey!, {
    auth: {
      storage: createTestStorage(),
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await supabase.auth.signUp({
    email: `nutritone-attempts-${prefix}-${randomUUID()}@example.test`,
    password: `Test-${randomUUID()}-9`,
  });
  if (error) throw error;
  if (!data.session || !data.user) {
    throw new Error('Email confirmation must be disabled for integration tests.');
  }
  return { supabase, userId: data.user.id };
}

async function usageRow(admin: SupabaseClient, userId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await admin
    .from('food_recognition_daily_usage')
    .select('request_count, attempt_count')
    .eq('user_id', userId)
    .eq('usage_date', today)
    .maybeSingle();
  if (error) throw error;
  return data as { request_count: number; attempt_count: number } | null;
}

integration('food recognition attempt cap (real database)', () => {
  let admin: SupabaseClient;

  beforeAll(() => {
    admin = createClient(url!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  });

  it('configures attempt limits at 3x the scan limits per plan', async () => {
    const { data, error } = await admin
      .from('plan_limits')
      .select('plan, daily_scan_limit, daily_attempt_limit')
      .order('plan');
    expect(error).toBeNull();
    const limits = Object.fromEntries(
      (data ?? []).map((row) => [row.plan, row]),
    ) as Record<string, { daily_scan_limit: number; daily_attempt_limit: number }>;
    expect(limits.free.daily_attempt_limit).toBe(limits.free.daily_scan_limit * 3);
    expect(limits.premium.daily_attempt_limit).toBe(limits.premium.daily_scan_limit * 3);
    expect(limits.free.daily_attempt_limit).toBe(6);
    expect(limits.premium.daily_attempt_limit).toBe(30);
  });

  it('v2: refunds never restore attempts; the 7th model call hits attempt_limit', async () => {
    const { supabase: user, userId } = await signUp('v2');

    // Six accepted claims, each released afterwards to refund the scan —
    // mimicking provider failures and no-food-found outcomes. Free plan:
    // 2 scans/day but 6 attempts/day.
    for (let i = 0; i < 6; i += 1) {
      const requestId = randomUUID();
      const claim = await user.rpc('claim_food_recognition_v2', {
        p_request_id: requestId,
        p_payload_fingerprint: `${FINGERPRINT.slice(0, 60)}${i.toString().padStart(4, '0')}`,
      });
      expect(claim.error).toBeNull();
      expect(claim.data).toMatchObject({ status: 'accepted' });

      const release = await admin.rpc('release_food_recognition', {
        p_request_id: requestId,
        p_user_id: userId,
      });
      expect(release.error).toBeNull();
      expect(release.data).toBe('released');
    }

    const afterReleases = await usageRow(admin, userId);
    expect(afterReleases?.attempt_count).toBe(6);
    // All six scans were refunded.
    expect(afterReleases?.request_count).toBe(0);

    // Scans remain (0 of 2 used) but attempts are exhausted.
    const blocked = await user.rpc('claim_food_recognition_v2', {
      p_request_id: randomUUID(),
      p_payload_fingerprint: FINGERPRINT,
    });
    expect(blocked.error).toBeNull();
    expect(blocked.data).toMatchObject({ status: 'attempt_limit' });
  }, 60_000);

  it('legacy: same attempt accounting through claim_food_recognition', async () => {
    const { supabase: user, userId } = await signUp('legacy');

    for (let i = 0; i < 6; i += 1) {
      const requestId = randomUUID();
      const claim = await user.rpc('claim_food_recognition', { p_request_id: requestId });
      expect(claim.error).toBeNull();
      expect(claim.data).toBe('accepted');

      const release = await admin.rpc('release_food_recognition', {
        p_request_id: requestId,
        p_user_id: userId,
      });
      expect(release.error).toBeNull();
      expect(release.data).toBe('released');
    }

    const afterReleases = await usageRow(admin, userId);
    expect(afterReleases?.attempt_count).toBe(6);
    expect(afterReleases?.request_count).toBe(0);

    const blocked = await user.rpc('claim_food_recognition', { p_request_id: randomUUID() });
    expect(blocked.error).toBeNull();
    expect(blocked.data).toBe('attempt_limit');
  }, 60_000);

  it('scan exhaustion still reports limit before the attempt cap matters', async () => {
    const { supabase: user } = await signUp('scans');

    // No releases: two accepted claims exhaust the free scan quota while
    // attempts remain — the third must be 'limit', not 'attempt_limit'.
    const results = await Promise.all([
      user.rpc('claim_food_recognition_v2', {
        p_request_id: randomUUID(),
        p_payload_fingerprint: FINGERPRINT,
      }),
      user.rpc('claim_food_recognition_v2', {
        p_request_id: randomUUID(),
        p_payload_fingerprint: FINGERPRINT,
      }),
      user.rpc('claim_food_recognition_v2', {
        p_request_id: randomUUID(),
        p_payload_fingerprint: FINGERPRINT,
      }),
    ]);
    const statuses = results.map((r) => (r.data as { status?: string })?.status).sort();
    expect(statuses).toEqual(['accepted', 'accepted', 'limit']);
  }, 60_000);
});
