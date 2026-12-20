import * as Crypto from 'expo-crypto';

import { requireSupabase } from '@/lib/supabase';
import type { FoodLanguage } from '@/lib/database.types';
import type { MealLogRow, MealMutationResult, MealType } from '@/features/meals/meal-types';

export function createIdempotencyKey(): string {
  return Crypto.randomUUID();
}

export async function addMealItem(input: {
  idempotencyKey: string;
  logDate: string;
  mealType: MealType;
  foodId: string;
  servingId: string | null;
  quantityGrams: number;
  language: FoodLanguage;
}): Promise<MealMutationResult> {
  const { data, error } = await requireSupabase().rpc('add_meal_item', {
    p_idempotency_key: input.idempotencyKey,
    p_log_date: input.logDate,
    p_meal_type: input.mealType,
    p_food_id: input.foodId,
    p_serving_id: input.servingId,
    p_quantity_grams: input.quantityGrams,
    p_language: input.language,
  });

  if (error) throw error;
  if (!data) throw new Error('The meal item was not returned after database confirmation.');
  return data;
}

export async function getDailyMeals(logDate: string): Promise<MealLogRow[]> {
  const { data, error } = await requireSupabase().rpc('get_daily_meals', {
    p_log_date: logDate,
  });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function updateMealItem(input: {
  idempotencyKey: string;
  itemId: string;
  quantityGrams: number;
}): Promise<MealMutationResult> {
  const { data, error } = await requireSupabase().rpc('update_meal_item', {
    p_idempotency_key: input.idempotencyKey,
    p_item_id: input.itemId,
    p_quantity_grams: input.quantityGrams,
  });

  if (error) throw error;
  if (!data) throw new Error('The meal item was not returned after database confirmation.');
  return data;
}

export async function deleteMealItem(input: {
  idempotencyKey: string;
  itemId: string;
}): Promise<MealMutationResult> {
  const { data, error } = await requireSupabase().rpc('delete_meal_item', {
    p_idempotency_key: input.idempotencyKey,
    p_item_id: input.itemId,
  });

  if (error) throw error;
  if (!data) throw new Error('The deletion was not confirmed by the database.');
  return data;
}
