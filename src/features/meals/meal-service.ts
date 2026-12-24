import * as Crypto from 'expo-crypto';

import { requireSupabase } from '@/lib/supabase';
import { withRequestTimeout } from '@/lib/request-timeout';
import type { FoodLanguage } from '@/lib/database.types';
import type { MealLogRow, MealMutationResult, MealType } from '@/features/meals/meal-types';

export function createIdempotencyKey(): string {
  return Crypto.randomUUID();
}

// Meal mutations are idempotent server-side via p_idempotency_key, so a
// client-side timeout is always safe: retrying replays the stored result
// instead of creating a duplicate row.
const MUTATION_TIMEOUT_MS = 20_000;
const READ_TIMEOUT_MS = 20_000;

export async function addMealItem(input: {
  idempotencyKey: string;
  logDate: string;
  mealType: MealType;
  foodId: string;
  servingId: string | null;
  quantityGrams: number;
  language: FoodLanguage;
}): Promise<MealMutationResult> {
  const { data, error } = await withRequestTimeout(
    requireSupabase().rpc('add_meal_item', {
      p_idempotency_key: input.idempotencyKey,
      p_log_date: input.logDate,
      p_meal_type: input.mealType,
      p_food_id: input.foodId,
      p_serving_id: input.servingId,
      p_quantity_grams: input.quantityGrams,
      p_language: input.language,
    }),
    MUTATION_TIMEOUT_MS,
    'Saving the meal item timed out. Check your connection and try again.',
  );

  if (error) throw error;
  if (!data) throw new Error('The meal item was not returned after database confirmation.');
  return data;
}

export async function getDailyMeals(logDate: string): Promise<MealLogRow[]> {
  const { data, error } = await withRequestTimeout(
    requireSupabase().rpc('get_daily_meals', {
      p_log_date: logDate,
    }),
    READ_TIMEOUT_MS,
    'Loading daily meals timed out. Check your connection and try again.',
  );

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function updateMealItem(input: {
  idempotencyKey: string;
  itemId: string;
  quantityGrams: number;
}): Promise<MealMutationResult> {
  const { data, error } = await withRequestTimeout(
    requireSupabase().rpc('update_meal_item', {
      p_idempotency_key: input.idempotencyKey,
      p_item_id: input.itemId,
      p_quantity_grams: input.quantityGrams,
    }),
    MUTATION_TIMEOUT_MS,
    'Updating the meal item timed out. Check your connection and try again.',
  );

  if (error) throw error;
  if (!data) throw new Error('The meal item was not returned after database confirmation.');
  return data;
}

export async function deleteMealItem(input: {
  idempotencyKey: string;
  itemId: string;
}): Promise<MealMutationResult> {
  const { data, error } = await withRequestTimeout(
    requireSupabase().rpc('delete_meal_item', {
      p_idempotency_key: input.idempotencyKey,
      p_item_id: input.itemId,
    }),
    MUTATION_TIMEOUT_MS,
    'Deleting the meal item timed out. Check your connection and try again.',
  );

  if (error) throw error;
  if (!data) throw new Error('The deletion was not confirmed by the database.');
  return data;
}
