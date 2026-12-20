import { requireSupabase } from '@/lib/supabase';
import type {
  FoodCatalogNutritionRow,
  FoodCatalogSearchRow,
  FoodCatalogServingRow,
  FoodSearchOptions,
} from '@/features/food-catalog/food-types';

const MAX_SEARCH_QUERY_LENGTH = 80;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;

function validatePagination(limit: number, offset: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_LIMIT) {
    throw new RangeError(`Search limit must be an integer between 1 and ${MAX_SEARCH_LIMIT}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError('Search offset must be a non-negative integer.');
  }
}

export async function searchFoodCatalog(options: FoodSearchOptions): Promise<FoodCatalogSearchRow[]> {
  const query = options.query.trim();
  if (query.length === 0) return [];
  if (query.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new RangeError(`Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters.`);
  }

  const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  const offset = options.offset ?? 0;
  validatePagination(limit, offset);

  const { data, error } = await requireSupabase().rpc('search_food_catalog', {
    p_query: query,
    p_language: options.language ?? 'en',
    p_category: options.category ?? null,
    p_dietary_classification: options.dietaryClassification ?? null,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) throw error;
  return data;
}

export async function getFoodNutritionRecords(foodId: string): Promise<FoodCatalogNutritionRow[]> {
  if (foodId.trim().length === 0) {
    throw new TypeError('Food ID is required.');
  }

  const { data, error } = await requireSupabase()
    .from('food_catalog_nutrition')
    .select('*')
    .eq('food_id', foodId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw error;
  return data;
}

export async function getFoodsNutritionRecords(foodIds: string[]): Promise<FoodCatalogNutritionRow[]> {
  if (foodIds.length === 0) return [];
  if (foodIds.some((foodId) => foodId.trim().length === 0)) {
    throw new TypeError('Every food ID is required.');
  }

  const { data, error } = await requireSupabase()
    .from('food_catalog_nutrition')
    .select('*')
    .in('food_id', foodIds)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) throw error;
  return data;
}

export async function getFoodServings(foodId: string): Promise<FoodCatalogServingRow[]> {
  if (foodId.trim().length === 0) {
    throw new TypeError('Food ID is required.');
  }

  const { data, error } = await requireSupabase()
    .from('food_catalog_servings')
    .select('*')
    .eq('food_id', foodId)
    .order('grams', { ascending: true })
    .limit(50);

  if (error) throw error;
  return data;
}
