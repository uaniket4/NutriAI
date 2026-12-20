import type { MealLogItemRow, MealLogRow, MealType } from '@/features/meals/meal-types';

export type NutritionTotals = {
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  fibre: number | null;
};

export type MealNutritionSummary = {
  mealType: MealType;
  itemCount: number;
  totals: NutritionTotals;
};

export type DailyNutritionSummary = {
  itemCount: number;
  totals: NutritionTotals;
  meals: MealNutritionSummary[];
};

type SnapshotField = keyof Pick<
  MealLogItemRow,
  | 'calories_snapshot'
  | 'protein_snapshot'
  | 'carbohydrates_snapshot'
  | 'fat_snapshot'
  | 'fibre_snapshot'
>;

const mealTypes: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function sumSnapshot(items: MealLogItemRow[], field: SnapshotField): number | null {
  if (items.length === 0) return 0;
  if (items.some((item) => item[field] === null)) return null;

  const total = items.reduce((sum, item) => sum + (item[field] ?? 0), 0);
  if (!Number.isFinite(total)) {
    throw new RangeError(`Aggregated ${field} total is outside the supported numeric range.`);
  }
  return total;
}

function summarizeItems(items: MealLogItemRow[]): NutritionTotals {
  return {
    calories: sumSnapshot(items, 'calories_snapshot'),
    protein: sumSnapshot(items, 'protein_snapshot'),
    carbohydrates: sumSnapshot(items, 'carbohydrates_snapshot'),
    fat: sumSnapshot(items, 'fat_snapshot'),
    fibre: sumSnapshot(items, 'fibre_snapshot'),
  };
}

export function aggregateDailyNutrition(meals: MealLogRow[]): DailyNutritionSummary {
  const items = meals.flatMap((meal) => meal.items ?? []);

  return {
    itemCount: items.length,
    totals: summarizeItems(items),
    meals: mealTypes.map((mealType) => {
      const mealItems = meals
        .filter((meal) => meal.meal_type === mealType)
        .flatMap((meal) => meal.items ?? []);
      return {
        mealType,
        itemCount: mealItems.length,
        totals: summarizeItems(mealItems),
      };
    }),
  };
}
