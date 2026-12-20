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
const serviceRoleKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const integration = describe.skipIf(!url || !anonKey);

integration('meal logging RPC security and persistence', () => {
  let userA: SupabaseClient;
  let userB: SupabaseClient;
  let userAId: string;
  let foodId: string;
  let servingId: string | null;
  let createdItemId: string;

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

  beforeAll(async () => {
    userA = client();
    userB = client();

    const suffix = randomUUID();
    const [signUpA, signUpB] = await Promise.all([
      userA.auth.signUp({
        email: `nutriai-meal-a-${suffix}@example.test`,
        password: `Test-${randomUUID()}-9`,
        options: { data: { display_name: 'Meal Test A' } },
      }),
      userB.auth.signUp({
        email: `nutriai-meal-b-${suffix}@example.test`,
        password: `Test-${randomUUID()}-8`,
        options: { data: { display_name: 'Meal Test B' } },
      }),
    ]);

    if (signUpA.error) throw signUpA.error;
    if (signUpB.error) throw signUpB.error;
    if (!signUpA.data.session || !signUpB.data.session || !signUpA.data.user) {
      throw new Error('Local Supabase email confirmation must be disabled for meal integration tests.');
    }
    userAId = signUpA.data.user.id;

    const { data: food, error: foodError } = await userA
      .from('food_catalog_items')
      .select('id')
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();
    if (foodError) throw foodError;
    if (!food) throw new Error('Food catalogue seed data is required.');
    foodId = food.id;

    const { data: serving } = await userA
      .from('food_catalog_servings')
      .select('id')
      .eq('food_id', foodId)
      .limit(1)
      .maybeSingle();
    servingId = serving?.id ?? null;
  }, 30_000);

  it('requires authentication and rejects direct meal-table writes', async () => {
    const unauthenticated = client();
    const { error: rpcError } = await unauthenticated.rpc('get_daily_meals', {
      p_log_date: '2026-12-12',
    });
    expect(rpcError).not.toBeNull();

    const { error: directInsertError } = await userA
      .from('meal_logs')
      .insert({ user_id: userAId, log_date: '2026-12-12', meal_type: 'breakfast' });
    expect(directInsertError?.code).toBe('42501');
  });

  it('creates one parent and item for repeated identical submissions', async () => {
    const key = randomUUID();
    const payload = {
      p_idempotency_key: key,
      p_log_date: '2026-12-12',
      p_meal_type: 'breakfast',
      p_food_id: foodId,
      p_serving_id: servingId,
      p_quantity_grams: 80,
      p_language: 'en',
    };

    const [first, second] = await Promise.all([
      userA.rpc('add_meal_item', payload),
      userA.rpc('add_meal_item', payload),
    ]);

    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect(first.data).toEqual(second.data);

    const result = first.data as {
      meal_log_id: string;
      meal_item: { id: string; quantity_grams: number };
    };
    createdItemId = result.meal_item.id;
    expect(createdItemId).toBeTruthy();

    const daily = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(daily.error).toBeNull();
    const meals = daily.data as { meal_type: string; items: { id: string }[] }[];
    expect(meals.filter((meal) => meal.meal_type === 'breakfast')).toHaveLength(1);
    expect(meals.flatMap((meal) => meal.items).filter((item) => item.id === createdItemId)).toHaveLength(1);
  });

  it('rejects idempotency key reuse with a different payload', async () => {
    const key = randomUUID();
    const first = await userA.rpc('add_meal_item', {
      p_idempotency_key: key,
      p_log_date: '2026-12-13',
      p_meal_type: 'lunch',
      p_food_id: foodId,
      p_serving_id: servingId,
      p_quantity_grams: 80,
      p_language: 'en',
    });
    expect(first.error).toBeNull();

    const reused = await userA.rpc('add_meal_item', {
      p_idempotency_key: key,
      p_log_date: '2026-12-13',
      p_meal_type: 'lunch',
      p_food_id: foodId,
      p_serving_id: servingId,
      p_quantity_grams: 120,
      p_language: 'en',
    });
    expect(reused.error?.code).toBe('23505');
  });

  it('isolates cross-user reads, updates and deletes', async () => {
    const daily = await userB.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(daily.error).toBeNull();
    expect(daily.data).toEqual([]);

    const update = await userB.rpc('update_meal_item', {
      p_idempotency_key: randomUUID(),
      p_item_id: createdItemId,
      p_quantity_grams: 120,
    });
    expect(update.error?.code).toBe('42501');

    const remove = await userB.rpc('delete_meal_item', {
      p_idempotency_key: randomUUID(),
      p_item_id: createdItemId,
    });
    expect(remove.error?.code).toBe('42501');
  });

  it('updates quantity from stored historical nutrient bases', async () => {
    const before = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(before.error).toBeNull();
    const beforeMeals = before.data as { items: { id: string; quantity_grams: number; calories_snapshot: number | null }[] }[];
    const beforeItem = beforeMeals.flatMap((meal) => meal.items).find((item) => item.id === createdItemId);
    expect(beforeItem).toBeTruthy();

    const update = await userA.rpc('update_meal_item', {
      p_idempotency_key: randomUUID(),
      p_item_id: createdItemId,
      p_quantity_grams: 160,
    });
    expect(update.error).toBeNull();

    const after = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(after.error).toBeNull();
    const afterMeals = after.data as { items: { id: string; quantity_grams: number }[] }[];
    const afterItem = afterMeals.flatMap((meal) => meal.items).find((item) => item.id === createdItemId);
    expect(afterItem?.quantity_grams).toBe(160);
  });

  it('preserves historical snapshots and nutrient bases after catalogue changes', async () => {
    if (!serviceRoleKey) {
      throw new Error('SUPABASE_TEST_SERVICE_ROLE_KEY is required for disposable catalogue rollback verification.');
    }

    const serviceRole = createClient(url!, serviceRoleKey!, {
      auth: {
        storage: createTestStorage(),
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const beforeDaily = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(beforeDaily.error).toBeNull();
    const beforeMeals = beforeDaily.data as { items: { id: string; calories_snapshot: number | null; energy_kcal_basis_per_100g: number | null }[] }[];
    const beforeItem = beforeMeals.flatMap((meal) => meal.items).find((item) => item.id === createdItemId);
    expect(beforeItem).toBeTruthy();

    const original = await serviceRole
      .from('food_catalog_nutrition')
      .select('id, energy_kcal_per_100g')
      .eq('food_id', foodId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    expect(original.error).toBeNull();
    expect(original.data).toBeTruthy();

    const originalCalories = original.data!.energy_kcal_per_100g as number;
    const changedCalories = originalCalories + 100;
    const change = await serviceRole
      .from('food_catalog_nutrition')
      .update({ energy_kcal_per_100g: changedCalories })
      .eq('id', original.data!.id);
    expect(change.error).toBeNull();

    const afterDaily = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-12' });
    expect(afterDaily.error).toBeNull();
    const afterMeals = afterDaily.data as { items: { id: string; calories_snapshot: number | null; energy_kcal_basis_per_100g: number | null }[] }[];
    const afterItem = afterMeals.flatMap((meal) => meal.items).find((item) => item.id === createdItemId);
    expect(afterItem?.calories_snapshot).toBe(beforeItem?.calories_snapshot);
    expect(afterItem?.energy_kcal_basis_per_100g).toBe(beforeItem?.energy_kcal_basis_per_100g);

    const restore = await serviceRole
      .from('food_catalog_nutrition')
      .update({ energy_kcal_per_100g: originalCalories })
      .eq('id', original.data!.id);
    expect(restore.error).toBeNull();
  });

  it('rolls back the idempotency key when item insertion fails', async () => {
    const key = randomUUID();
    const missingFoodId = randomUUID();
    const failed = await userA.rpc('add_meal_item', {
      p_idempotency_key: key,
      p_log_date: '2026-12-16',
      p_meal_type: 'dinner',
      p_food_id: missingFoodId,
      p_serving_id: null,
      p_quantity_grams: 100,
      p_language: 'en',
    });
    expect(failed.error?.code).toBe('23503');

    const retried = await userA.rpc('add_meal_item', {
      p_idempotency_key: key,
      p_log_date: '2026-12-16',
      p_meal_type: 'dinner',
      p_food_id: foodId,
      p_serving_id: servingId,
      p_quantity_grams: 100,
      p_language: 'en',
    });
    expect(retried.error).toBeNull();
  });

  it('rolls back invalid mutations and separates local diary dates', async () => {
    const invalid = await userA.rpc('add_meal_item', {
      p_idempotency_key: randomUUID(),
      p_log_date: '2026-12-14',
      p_meal_type: 'snack',
      p_food_id: foodId,
      p_serving_id: servingId,
      p_quantity_grams: 0,
      p_language: 'en',
    });
    expect(invalid.error?.code).toBe('22023');

    const wrongDate = await userA.rpc('get_daily_meals', { p_log_date: '2026-12-15' });
    expect(wrongDate.error).toBeNull();
    expect(wrongDate.data).toEqual([]);
  });

  it('deletes its own item exactly once', async () => {
    const key = randomUUID();
    const first = await userA.rpc('delete_meal_item', {
      p_idempotency_key: key,
      p_item_id: createdItemId,
    });
    expect(first.error).toBeNull();

    const repeated = await userA.rpc('delete_meal_item', {
      p_idempotency_key: key,
      p_item_id: createdItemId,
    });
    expect(repeated.error).toBeNull();
    expect(repeated.data).toEqual(first.data);
  });
});
