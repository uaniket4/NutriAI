import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

type TestStorage = {
  values: Map<string, string>;
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

function createTestStorage(): TestStorage {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async (key) => { values.delete(key); },
  };
}

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const integration = describe.skipIf(!url || !anonKey);

integration('Supabase authentication, profile, preferences, and RLS', () => {
  let userA: SupabaseClient;
  let userB: SupabaseClient;
  let storageA: TestStorage;
  let emailA: string;
  let passwordA: string;
  let userAId: string;
  let userBId: string;

  function client(storage: TestStorage) {
    return createClient(url!, anonKey!, {
      auth: {
        storage,
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  beforeAll(async () => {
    storageA = createTestStorage();
    const storageB = createTestStorage();
    userA = client(storageA);
    userB = client(storageB);
    const suffix = randomUUID();
    emailA = `nutriai-${suffix}@example.test`;
    passwordA = `Test-${randomUUID()}-9`;
    const emailB = `nutriai-${randomUUID()}@example.test`;
    const passwordB = `Test-${randomUUID()}-8`;

    const [signUpA, signUpB] = await Promise.all([
      userA.auth.signUp({ email: emailA, password: passwordA, options: { data: { display_name: 'Test A' } } }),
      userB.auth.signUp({ email: emailB, password: passwordB, options: { data: { display_name: 'Test B' } } }),
    ]);
    if (signUpA.error) throw signUpA.error;
    if (signUpB.error) throw signUpB.error;
    if (!signUpA.data.session || !signUpB.data.session || !signUpA.data.user || !signUpB.data.user) {
      throw new Error('Local Supabase email confirmation must be disabled for the integration test project.');
    }
    userAId = signUpA.data.user.id;
    userBId = signUpB.data.user.id;
  }, 30_000);

  it('registers users and creates own profile and preference records', async () => {
    const { data: profile, error: profileError } = await userA.from('profiles').select('*').single();
    const { data: preferences, error: preferencesError } = await userA.from('user_preferences').select('*').single();

    expect(profileError).toBeNull();
    expect(profile?.user_id).toBe(userAId);
    expect(profile?.display_name).toBe('Test A');
    expect(preferencesError).toBeNull();
    expect(preferences?.language).toBe('en');
    expect(preferences?.theme).toBe('light');
  });

  it('rejects invalid credentials', async () => {
    const unauthenticated = client(createTestStorage());
    const { error } = await unauthenticated.auth.signInWithPassword({
      email: emailA,
      password: 'definitely-not-the-password',
    });
    expect(error).not.toBeNull();
  });

  it('supports login and profile editing', async () => {
    await userA.auth.signOut();
    const { error: loginError } = await userA.auth.signInWithPassword({ email: emailA, password: passwordA });
    expect(loginError).toBeNull();

    const { error: updateError } = await userA.from('profiles').update({
      display_name: 'Updated Test A',
      height_cm: 170,
      current_weight_kg: 65,
      goal: 'maintain_weight',
      activity_level: 'moderate',
      dietary_preference: 'vegetarian',
      allergies: ['peanuts'],
    }).eq('user_id', userAId);
    expect(updateError).toBeNull();

    const { data: profile } = await userA.from('profiles').select('*').single();
    expect(profile).toMatchObject({ display_name: 'Updated Test A', height_cm: 170, allergies: ['peanuts'] });
  });

  it('persists preferences and isolates both users’ rows', async () => {
    const { error: preferenceError } = await userA.from('user_preferences')
      .update({ language: 'mr', theme: 'dark' })
      .eq('user_id', userAId);
    expect(preferenceError).toBeNull();

    const { data: ownPreferences } = await userA.from('user_preferences').select('*').single();
    expect(ownPreferences).toMatchObject({ language: 'mr', theme: 'dark' });

    const { data: otherProfile } = await userA.from('profiles').select('*').eq('user_id', userBId).maybeSingle();
    expect(otherProfile).toBeNull();

    const { data: otherPreferences } = await userA.from('user_preferences')
      .select('*')
      .eq('user_id', userBId)
      .maybeSingle();
    expect(otherPreferences).toBeNull();

    const { data: updatedRows, error: crossUpdateError } = await userA.from('profiles')
      .update({ display_name: 'Should not be visible' })
      .eq('user_id', userBId)
      .select();
    expect(crossUpdateError).toBeNull();
    expect(updatedRows).toEqual([]);

    const { data: updatedPreferences, error: crossPreferenceUpdateError } = await userA.from('user_preferences')
      .update({ language: 'hi' })
      .eq('user_id', userBId)
      .select();
    expect(crossPreferenceUpdateError).toBeNull();
    expect(updatedPreferences).toEqual([]);
  });

  it('rejects cross-user inserts for profiles and preferences', async () => {
    const [profileInsert, preferenceInsert] = await Promise.all([
      userA.from('profiles').insert({ user_id: userBId, display_name: 'Unauthorized profile' }),
      userA.from('user_preferences').insert({ user_id: userBId }),
    ]);

    expect(profileInsert.error?.code).toBe('42501');
    expect(preferenceInsert.error?.code).toBe('42501');
  });

  it('restores a saved session from a new client and clears it on logout', async () => {
    const restartedClient = client(storageA);
    const { data: restored } = await restartedClient.auth.getSession();
    expect(restored.session?.user.id).toBe(userAId);

    const { error } = await restartedClient.auth.signOut();
    expect(error).toBeNull();
    const { data: afterLogout } = await restartedClient.auth.getSession();
    expect(afterLogout.session).toBeNull();
  });
});
