import type {
  DietaryClassification,
  FoodCatalogNutritionRow,
  FoodCatalogSearchRow,
  FoodCatalogServingRow,
  FoodCategory,
  FoodLanguage,
} from '@/lib/database.types';

export type {
  DietaryClassification,
  FoodCatalogNutritionRow,
  FoodCatalogSearchRow,
  FoodCatalogServingRow,
  FoodCategory,
  FoodLanguage,
};

export type FoodSearchOptions = {
  query: string;
  language?: FoodLanguage;
  category?: FoodCategory;
  dietaryClassification?: DietaryClassification;
  limit?: number;
  offset?: number;
};

export type NutritionPer100g = {
  energyKcal: number | null;
  proteinG: number | null;
  carbohydratesG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sugarsG: number | null;
  sodiumMg: number | null;
};

export type NutritionAmounts = NutritionPer100g;
