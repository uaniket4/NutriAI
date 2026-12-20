import { afterEach, describe, expect, it, vi } from 'vitest';

import { getLocalLogDate } from '@/features/meals/meal-date';
import { aggregateDailyNutrition } from '@/features/meals/daily-nutrition';
import type { MealLogItemRow, MealLogRow } from '@/features/meals/meal-types';

const { getDailyMealsMock } = vi.hoisted(() => ({ getDailyMealsMock: vi.fn() }));

vi.mock('@/features/meals/meal-service', () => ({
  getDailyMeals: getDailyMealsMock,
}));

function meal(date: string, calories: number): MealLogRow {
  const item: MealLogItemRow = {
    id: `item-${date}`,
    meal_log_id: `meal-${date}`,
    food_id: 'food-id',
    serving_id: null,
    food_name_snapshot: 'Test food',
    serving_name_snapshot: null,
    quantity_grams: 100,
    energy_kcal_basis_per_100g: calories,
    protein_g_basis_per_100g: 10,
    carbohydrates_g_basis_per_100g: 20,
    fat_g_basis_per_100g: 4,
    fiber_g_basis_per_100g: 5,
    sugars_g_basis_per_100g: null,
    sodium_mg_basis_per_100g: 20,
    calories_snapshot: calories,
    protein_snapshot: 10,
    carbohydrates_snapshot: 20,
    fat_snapshot: 4,
    fibre_snapshot: 5,
    sugar_snapshot: null,
    sodium_snapshot: 20,
    source_id: 'source',
    source_reference: 'reference',
    data_status: 'survey_reference',
    source_context: 'test',
    created_at: `${date}T12:00:00Z`,
    updated_at: `${date}T12:00:00Z`,
  };

  return {
    id: `meal-${date}`,
    log_date: date,
    meal_type: 'breakfast',
    notes: null,
    created_at: `${date}T12:00:00Z`,
    updated_at: `${date}T12:00:00Z`,
    items: [item],
  };
}

describe('meal diary store reinitialization', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on the current local date, fetches persisted meals again, and drops prior in-memory totals', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 13, 12));
    vi.resetModules();

    const firstModule = await import('@/features/meals/meal-diary-store');
    const today = getLocalLogDate(new Date());
    getDailyMealsMock.mockResolvedValueOnce([meal(today, 999)]);
    await firstModule.useMealDiaryStore.getState().load('user-a', today);
    expect(aggregateDailyNutrition(firstModule.useMealDiaryStore.getState().meals).totals.calories).toBe(999);

    vi.resetModules();
    const reinitializedModule = await import('@/features/meals/meal-diary-store');
    expect(reinitializedModule.useMealDiaryStore.getState()).toMatchObject({
      selectedDate: today,
      meals: [],
      loadedDate: null,
      loadedUserId: null,
    });

    getDailyMealsMock.mockResolvedValueOnce([meal(today, 125)]);
    await reinitializedModule.useMealDiaryStore.getState().load('user-a', today);

    expect(getDailyMealsMock).toHaveBeenNthCalledWith(1, today);
    expect(getDailyMealsMock).toHaveBeenNthCalledWith(2, today);
    expect(aggregateDailyNutrition(reinitializedModule.useMealDiaryStore.getState().meals).totals.calories).toBe(125);
  });
});
