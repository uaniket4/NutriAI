import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs against a real Supabase (local stack or staging) when
// SUPABASE_TEST_URL / SUPABASE_TEST_ANON_KEY / SUPABASE_TEST_SERVICE_ROLE_KEY
// are set; skipped otherwise, matching the other *.integration.test.ts files.

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const integration = describe.skipIf(!url || !anonKey || !serviceRoleKey);

type Storage = {
  values: Map<string, string>;
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

function createTestStorage(): Storage {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async (key) => { values.delete(key); },
  };
}

function client() {
  return createClient(url!, anonKey!, {
    auth: {
      storage: createTestStorage(),
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function daysAgo(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

integration('premium insights and subscription expiry guard (real database)', () => {
  let admin: SupabaseClient;
  let premiumUser: SupabaseClient;
  let streakUser: SupabaseClient;
  let freeUser: SupabaseClient;
  let lifetimeUser: SupabaseClient;
  let premiumUserId: string;
  let streakUserId: string;
  let lifetimeUserId: string;
  let foodId: string;

  async function signUp(prefix: string) {
    const supabase = client();
    const { data, error } = await supabase.auth.signUp({
      email: `nutritone-${prefix}-${randomUUID()}@example.test`,
      password: `Test-${randomUUID()}-9`,
    });
    if (error) throw error;
    if (!data.session || !data.user) {
      throw new Error('Email confirmation must be disabled for integration tests.');
    }
    return { supabase, userId: data.user.id };
  }

  async function grantPremium(userId: string) {
    const { error } = await admin.from('subscriptions').upsert({
      user_id: userId,
      entitlement: 'premium',
      status: 'active',
      expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
      last_event_type: 'TEST',
      last_event_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw error;
  }

  async function logMeal(userId: string, logDate: string, calories: number) {
    const { data: log, error: logError } = await admin
      .from('meal_logs')
      .insert({ user_id: userId, log_date: logDate, meal_type: 'lunch' })
      .select('id')
      .single();
    if (logError) throw logError;
    const { error: itemError } = await admin.from('meal_log_items').insert({
      meal_log_id: log.id,
      food_id: foodId,
      food_name_snapshot: 'Integration food',
      quantity_grams: 100,
      calories_snapshot: calories,
      protein_snapshot: 10,
      fibre_snapshot: 4,
      source_id: 'integration-src',
      source_reference: 'integration',
      data_status: 'estimated',
      source_context: 'integration test',
    });
    if (itemError) throw itemError;
  }

  beforeAll(async () => {
    admin = createClient(url!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const [premium, streak, free, lifetime] = await Promise.all([
      signUp('premium'),
      signUp('streak'),
      signUp('free'),
      signUp('lifetime'),
    ]);
    premiumUser = premium.supabase;
    premiumUserId = premium.userId;
    streakUser = streak.supabase;
    streakUserId = streak.userId;
    freeUser = free.supabase;
    lifetimeUser = lifetime.supabase;
    lifetimeUserId = lifetime.userId;

    await grantPremium(premiumUserId);
    await grantPremium(streakUserId);

    const { error: sourceError } = await admin.from('food_catalog_sources').upsert({
      source_id: 'integration-src',
      name: 'Integration',
      edition: 'test',
      source_url: 'https://example.test',
      license: 'MIT',
      license_url: 'https://example.test',
      attribution: 'test',
      notes: 'test',
    }, { onConflict: 'source_id' });
    if (sourceError) throw sourceError;

    const { data: food, error: foodError } = await admin
      .from('food_catalog_items')
      .insert({
        slug: `integration-food-${randomUUID().slice(0, 8)}`,
        category: 'other',
        preparation_state: 'cooked',
        dietary_classification: 'unknown',
      })
      .select('id')
      .single();
    if (foodError) throw foodError;
    foodId = food.id;
  }, 60_000);

  it('groups meals by the user-supplied local date, not the UTC date', async () => {
    // A meal "tomorrow" in UTC stands in for 1:00 am IST: it is already the
    // user's local today while the server's UTC date is still yesterday.
    const localToday = new Date();
    localToday.setUTCDate(localToday.getUTCDate() + 1);
    const localDate = localToday.toISOString().slice(0, 10);
    await logMeal(premiumUserId, localDate, 500);

    const { data: local, error: localError } = await premiumUser.rpc(
      'get_nutrition_insights',
      { p_today: localDate },
    );
    expect(localError).toBeNull();
    const daily = (local as { daily: { date: string; meals: number }[] }).daily;
    const entry = daily.find((day) => day.date === localDate);
    expect(entry?.meals).toBe(1);

    // Without p_today the window ends at the UTC date, so the same row is
    // outside the range — proving the parameter drives the grouping.
    const { data: utc, error: utcError } = await premiumUser.rpc('get_nutrition_insights');
    expect(utcError).toBeNull();
    const utcDaily = (utc as { daily: { date: string; meals: number }[] }).daily;
    expect(utcDaily.some((day) => day.date === localDate)).toBe(false);
  });

  it('reports streaks longer than the 21-day insights window', async () => {
    const end = '2030-06-15';
    for (let i = 29; i >= 0; i -= 1) {
      await logMeal(streakUserId, daysAgo(end, i), 400);
    }

    const { data, error } = await streakUser.rpc('get_nutrition_insights', { p_today: end });
    expect(error).toBeNull();
    const payload = data as { streak_days: number; daily: unknown[]; logged_days: number };
    expect(payload.daily).toHaveLength(21);
    expect(payload.logged_days).toBe(21);
    expect(payload.streak_days).toBe(30);
  });

  it('rejects non-premium callers server-side', async () => {
    const { error } = await freeUser.rpc('get_nutrition_insights');
    expect(error).not.toBeNull();
    expect(error?.message).toContain('premium_required');
  });

  it('rejects granting statuses with null expires_at but accepts infinity', async () => {
    const nullGrant = await admin.from('subscriptions').upsert({
      user_id: lifetimeUserId,
      entitlement: 'premium',
      status: 'active',
      expires_at: null,
      last_event_type: 'TEST',
      last_event_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    expect(nullGrant.error).not.toBeNull();

    const infinityGrant = await admin.from('subscriptions').upsert({
      user_id: lifetimeUserId,
      entitlement: 'premium',
      status: 'active',
      expires_at: 'infinity',
      last_event_type: 'TEST',
      last_event_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    expect(infinityGrant.error).toBeNull();

    const { data: isPremium, error: premiumError } = await lifetimeUser.rpc('is_premium', {
      p_user_id: lifetimeUserId,
    });
    expect(premiumError).toBeNull();
    expect(isPremium).toBe(true);

    // Non-granting statuses may still carry a null expiry.
    const expiredNull = await admin.from('subscriptions').upsert({
      user_id: lifetimeUserId,
      entitlement: 'premium',
      status: 'expired',
      expires_at: null,
      last_event_type: 'TEST',
      last_event_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    expect(expiredNull.error).toBeNull();
  });
});
