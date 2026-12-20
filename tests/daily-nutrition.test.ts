import { describe, expect, it } from 'vitest';

import { aggregateDailyNutrition } from '@/features/meals/daily-nutrition';
import type { MealLogItemRow, MealLogRow, MealType } from '@/features/meals/meal-types';

function item(id: string, values: Partial<MealLogItemRow> = {}): MealLogItemRow {
  return {
    id,
    meal_log_id: 'meal-id',
    food_id: `food-${id}`,
    serving_id: null,
    food_name_snapshot: `Food ${id}`,
    serving_name_snapshot: null,
    quantity_grams: 100,
    energy_kcal_basis_per_100g: 200,
    protein_g_basis_per_100g: 10,
    carbohydrates_g_basis_per_100g: 20,
    fat_g_basis_per_100g: 5,
    fiber_g_basis_per_100g: 3,
    sugars_g_basis_per_100g: null,
    sodium_mg_basis_per_100g: 20,
    calories_snapshot: 200,
    protein_snapshot: 10,
    carbohydrates_snapshot: 20,
    fat_snapshot: 5,
    fibre_snapshot: 3,
    sugar_snapshot: null,
    sodium_snapshot: 20,
    source_id: 'source',
    source_reference: 'ref',
    data_status: 'survey_reference',
    source_context: 'test source',
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    ...values,
  };
}

function meal(mealType: MealType, items: MealLogItemRow[]): MealLogRow {
  return {
    id: `${mealType}-id`,
    log_date: '2026-12-12',
    meal_type: mealType,
    notes: null,
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    items,
  };
}

describe('daily nutrition aggregation', () => {
  it('aggregates persisted snapshots across multiple meal categories', () => {
    const result = aggregateDailyNutrition([
      meal('breakfast', [item('one'), item('two', {
        calories_snapshot: 100,
        protein_snapshot: 4,
        carbohydrates_snapshot: 8,
        fat_snapshot: 2,
        fibre_snapshot: 1,
      })]),
      meal('lunch', [item('three', {
        calories_snapshot: 350,
        protein_snapshot: 24,
        carbohydrates_snapshot: 42,
        fat_snapshot: 14,
        fibre_snapshot: 6,
      })]),
    ]);

    expect(result.itemCount).toBe(3);
    expect(result.totals).toEqual({
      calories: 650,
      protein: 38,
      carbohydrates: 70,
      fat: 21,
      fibre: 10,
    });
    expect(result.meals.map(({ mealType, totals }) => [mealType, totals.calories])).toEqual([
      ['breakfast', 300],
      ['lunch', 350],
      ['dinner', 0],
      ['snack', 0],
    ]);
  });

  it('preserves unknown snapshot nutrients instead of treating them as zero', () => {
    const result = aggregateDailyNutrition([
      meal('breakfast', [
        item('known'),
        item('unknown', { protein_snapshot: null, calories_snapshot: null }),
      ]),
    ]);

    expect(result.totals.calories).toBeNull();
    expect(result.totals.protein).toBeNull();
    expect(result.totals.fat).toBe(10);
  });

  it('uses zero totals for an empty diary while keeping meal categories available', () => {
    const result = aggregateDailyNutrition([]);

    expect(result.itemCount).toBe(0);
    expect(result.totals).toEqual({
      calories: 0,
      protein: 0,
      carbohydrates: 0,
      fat: 0,
      fibre: 0,
    });
    expect(result.meals).toHaveLength(4);
    expect(result.meals.every((entry) => entry.itemCount === 0)).toBe(true);
  });

  it('reflects persisted additions, edits and deletions when refreshed data changes', () => {
    const breakfast = meal('breakfast', [item('one')]);
    const addedSnack = meal('snack', [item('two', { calories_snapshot: 90 })]);
    const afterAdd = aggregateDailyNutrition([breakfast, addedSnack]);
    expect(afterAdd.totals.calories).toBe(290);

    const editedBreakfast = meal('breakfast', [item('one', { calories_snapshot: 250 })]);
    const afterEdit = aggregateDailyNutrition([editedBreakfast, addedSnack]);
    expect(afterEdit.totals.calories).toBe(340);

    const afterDelete = aggregateDailyNutrition([editedBreakfast]);
    expect(afterDelete.totals.calories).toBe(250);
    expect(afterDelete.itemCount).toBe(1);
  });
});
