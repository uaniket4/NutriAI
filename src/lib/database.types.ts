import type { ActivityLevel, DietaryPreference, Goal, Sex } from '@/features/profile/profile-types';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ProfileRow = {
  user_id: string;
  display_name: string;
  date_of_birth: string | null;
  sex: Sex | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  goal: Goal | null;
  activity_level: ActivityLevel | null;
  dietary_preference: DietaryPreference | null;
  allergies: string[];
  exclusions: string[];
  created_at: string;
  updated_at: string;
};

export type UserPreferencesRow = {
  user_id: string;
  language: 'en' | 'hi' | 'mr';
  theme: 'light' | 'dark';
  created_at: string;
  updated_at: string;
};

export type FoodCatalogItemRow = {
  id: string;
  slug: string;
  category: FoodCategory;
  preparation_state: FoodPreparationState;
  dietary_classification: DietaryClassification;
  is_active: boolean;
  created_at: string;
};

export type FoodCatalogTranslationRow = {
  food_id: string;
  language_code: FoodLanguage;
  name: string;
  normalized_name: string;
};

export type FoodCatalogAliasRow = {
  id: string;
  food_id: string;
  language_code: FoodLanguage;
  alias: string;
  normalized_alias: string;
};

export type FoodCatalogSourceRow = {
  source_id: string;
  name: string;
  edition: string;
  source_url: string;
  license: string;
  license_url: string;
  attribution: string;
  notes: string;
};

export type FoodCatalogNutritionRow = {
  id: string;
  food_id: string;
  source_id: string;
  source_reference: string;
  data_status: FoodNutritionDataStatus;
  source_context: string;
  energy_kcal_per_100g: number | null;
  protein_g_per_100g: number | null;
  carbohydrates_g_per_100g: number | null;
  fat_g_per_100g: number | null;
  fiber_g_per_100g: number | null;
  sugars_g_per_100g: number | null;
  sodium_mg_per_100g: number | null;
  created_at: string;
};

export type FoodCatalogServingRow = {
  id: string;
  food_id: string;
  source_id: string;
  source_reference: string;
  name_en: string;
  name_hi: string;
  name_mr: string;
  grams: number;
  created_at: string;
};

export type FoodCatalogSearchRow = {
  id: string;
  slug: string;
  category: FoodCategory;
  preparation_state: FoodPreparationState;
  dietary_classification: DietaryClassification;
  display_name: string;
  name_en: string | null;
  name_hi: string | null;
  name_mr: string | null;
};

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type MealLogItemRow = {
  id: string;
  meal_log_id: string;
  food_id: string;
  serving_id: string | null;
  food_name_snapshot: string;
  serving_name_snapshot: string | null;
  quantity_grams: number;
  energy_kcal_basis_per_100g: number | null;
  protein_g_basis_per_100g: number | null;
  carbohydrates_g_basis_per_100g: number | null;
  fat_g_basis_per_100g: number | null;
  fiber_g_basis_per_100g: number | null;
  sugars_g_basis_per_100g: number | null;
  sodium_mg_basis_per_100g: number | null;
  calories_snapshot: number | null;
  protein_snapshot: number | null;
  carbohydrates_snapshot: number | null;
  fat_snapshot: number | null;
  fibre_snapshot: number | null;
  sugar_snapshot: number | null;
  sodium_snapshot: number | null;
  source_id: string;
  source_reference: string;
  data_status: FoodNutritionDataStatus;
  source_context: string;
  created_at: string;
  updated_at: string;
};

export type MealLogRow = {
  id: string;
  log_date: string;
  meal_type: MealType;
  notes: string | null;
  created_at: string;
  updated_at: string;
  items: MealLogItemRow[];
};

export type MealMutationResult = {
  meal_log_id: string;
  meal_item?: MealLogItemRow;
  deleted_item_id?: string;
  deleted?: boolean;
};

export type FoodLanguage = 'en' | 'hi' | 'mr';
export type FoodCategory = 'grain' | 'legume' | 'dairy' | 'vegetable' | 'snack' | 'prepared_dish' | 'meat' | 'other';
export type FoodPreparationState = 'raw' | 'cooked' | 'prepared' | 'fried' | 'baked';
export type DietaryClassification = 'vegetarian' | 'vegan' | 'eggetarian' | 'non_vegetarian' | 'unknown';
export type FoodNutritionDataStatus = 'survey_reference' | 'estimated' | 'incomplete';

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

type ProfileInsert = Pick<ProfileRow, 'user_id'> &
  Partial<Omit<ProfileRow, 'user_id' | 'created_at' | 'updated_at'>>;

type UserPreferencesInsert = Pick<UserPreferencesRow, 'user_id'> &
  Partial<Omit<UserPreferencesRow, 'user_id' | 'created_at' | 'updated_at'>>;

type FoodCatalogItemInsert = Pick<
  FoodCatalogItemRow,
  'slug' | 'category' | 'preparation_state' | 'dietary_classification'
> & Partial<Pick<FoodCatalogItemRow, 'id' | 'is_active' | 'created_at'>>;

type FoodCatalogTranslationInsert = Pick<FoodCatalogTranslationRow, 'food_id' | 'language_code' | 'name'>;
type FoodCatalogAliasInsert = Pick<FoodCatalogAliasRow, 'food_id' | 'language_code' | 'alias'> &
  Partial<Pick<FoodCatalogAliasRow, 'id'>>;
type FoodCatalogSourceInsert = FoodCatalogSourceRow;
type FoodCatalogNutritionInsert = Pick<
  FoodCatalogNutritionRow,
  'food_id' | 'source_id' | 'source_reference' | 'data_status' | 'source_context'
> &
  Partial<
    Pick<
      FoodCatalogNutritionRow,
      | 'id'
      | 'created_at'
      | 'energy_kcal_per_100g'
      | 'protein_g_per_100g'
      | 'carbohydrates_g_per_100g'
      | 'fat_g_per_100g'
      | 'fiber_g_per_100g'
      | 'sugars_g_per_100g'
      | 'sodium_mg_per_100g'
    >
  >;
type FoodCatalogServingInsert = Omit<FoodCatalogServingRow, 'id' | 'created_at'> &
  Partial<Pick<FoodCatalogServingRow, 'id' | 'created_at'>>;

type MealLogInsert = Pick<MealLogRow, 'log_date' | 'meal_type'> &
  Partial<Pick<MealLogRow, 'id' | 'notes' | 'created_at' | 'updated_at'>> & {
    user_id: string;
  };

type MealLogItemInsert = Omit<MealLogItemRow, 'id' | 'created_at' | 'updated_at'> &
  Partial<Pick<MealLogItemRow, 'id' | 'created_at' | 'updated_at'>>;

type MealMutationKeyRow = {
  user_id: string;
  idempotency_key: string;
  operation: 'add_meal_item' | 'update_meal_item' | 'delete_meal_item';
  payload: Json;
  result_payload: Json | null;
  created_at: string;
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: '14.1' };
  public: {
    Tables: {
      profiles: Table<ProfileRow, ProfileInsert, Partial<Omit<ProfileRow, 'user_id' | 'created_at' | 'updated_at'>>>;
      user_preferences: Table<UserPreferencesRow, UserPreferencesInsert, Partial<Omit<UserPreferencesRow, 'user_id' | 'created_at' | 'updated_at'>>>;
      food_catalog_sources: Table<FoodCatalogSourceRow, FoodCatalogSourceInsert, Partial<FoodCatalogSourceRow>>;
      food_catalog_items: Table<FoodCatalogItemRow, FoodCatalogItemInsert, Partial<FoodCatalogItemRow>>;
      food_catalog_translations: Table<
        FoodCatalogTranslationRow,
        FoodCatalogTranslationInsert,
        Partial<Pick<FoodCatalogTranslationRow, 'name'>>
      >;
      food_catalog_aliases: Table<
        FoodCatalogAliasRow,
        FoodCatalogAliasInsert,
        Partial<Pick<FoodCatalogAliasRow, 'alias'>>
      >;
      food_catalog_nutrition: Table<
        FoodCatalogNutritionRow,
        FoodCatalogNutritionInsert,
        Partial<Omit<FoodCatalogNutritionRow, 'id' | 'food_id' | 'created_at'>>
      >;
      food_catalog_servings: Table<
        FoodCatalogServingRow,
        FoodCatalogServingInsert,
        Partial<Omit<FoodCatalogServingRow, 'id' | 'food_id' | 'created_at'>>
      >;
      meal_logs: Table<MealLogRow, MealLogInsert, Partial<Omit<MealLogRow, 'id' | 'created_at' | 'updated_at'>>>;
      meal_log_items: Table<MealLogItemRow, MealLogItemInsert, Partial<Omit<MealLogItemRow, 'id' | 'created_at' | 'updated_at'>>>;
      meal_mutation_keys: Table<MealMutationKeyRow, never, never>;
    };
    Views: Record<string, never>;
    Functions: {
      normalize_food_search_text: {
        Args: { p_value: string };
        Returns: string | null;
      };
      search_food_catalog: {
        Args: {
          p_query: string;
          p_language?: FoodLanguage;
          p_category?: FoodCategory | null;
          p_dietary_classification?: DietaryClassification | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: FoodCatalogSearchRow[];
      };
      claim_food_recognition: {
        Args: { p_request_id: string };
        Returns: string;
      };
      add_meal_item: {
        Args: {
          p_idempotency_key: string;
          p_log_date: string;
          p_meal_type: MealType;
          p_food_id: string;
          p_serving_id: string | null;
          p_quantity_grams: number;
          p_language?: FoodLanguage;
        };
        Returns: MealMutationResult;
      };
      get_daily_meals: {
        Args: { p_log_date: string };
        Returns: MealLogRow[];
      };
      update_meal_item: {
        Args: {
          p_idempotency_key: string;
          p_item_id: string;
          p_quantity_grams: number;
        };
        Returns: MealMutationResult;
      };
      delete_meal_item: {
        Args: {
          p_idempotency_key: string;
          p_item_id: string;
        };
        Returns: MealMutationResult;
      };
      export_own_data: {
        Args: Record<string, never>;
        Returns: Json;
      };
      delete_own_account: {
        Args: Record<string, never>;
        Returns: null;
      };
      is_premium: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      get_nutrition_insights: {
        Args: Record<string, never>;
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
