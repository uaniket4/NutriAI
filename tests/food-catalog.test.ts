import { beforeEach, describe, expect, it, vi } from 'vitest';

import { searchFoodCatalog } from '@/features/food-catalog/food-catalog-service';
import { calculateNutrition, formatNutritionValue } from '@/features/food-catalog/nutrition-calculator';
import type { NutritionPer100g } from '@/features/food-catalog/food-types';

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({ rpc: rpcMock }),
}));

const nutrition: NutritionPer100g = {
  energyKcal: 210,
  proteinG: 5.7,
  carbohydratesG: 37,
  fatG: 4.05,
  fiberG: 1.8,
  sugarsG: null,
  sodiumMg: 309,
};

describe('nutrition calculator', () => {
  it('scales known per-100 g nutrients without rounding and preserves missing values', () => {
    const result = calculateNutrition(nutrition, 80);

    expect(result.energyKcal).toBe(168);
    expect(result.proteinG).toBeCloseTo(4.56, 10);
    expect(result.carbohydratesG).toBeCloseTo(29.6, 10);
    expect(result.fatG).toBeCloseTo(3.24, 10);
    expect(result.fiberG).toBeCloseTo(1.44, 10);
    expect(result.sugarsG).toBeNull();
    expect(result.sodiumMg).toBeCloseTo(247.2, 10);
  });

  it('rejects invalid quantities and nutrient inputs', () => {
    expect(() => calculateNutrition(nutrition, -1)).toThrow(RangeError);
    expect(() => calculateNutrition(nutrition, 0)).toThrow(RangeError);
    expect(() => calculateNutrition(nutrition, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => calculateNutrition({ ...nutrition, proteinG: Number.NaN }, 10)).toThrow(RangeError);
  });

  it('formats values for Indian locales only at display time', () => {
    expect(formatNutritionValue(1234.56)).toBe('1,234.6');
    expect(formatNutritionValue(12.5, 'hi')).toBe('१२.५');
    expect(formatNutritionValue(null)).toBe('-');
    expect(() => formatNutritionValue(Number.NaN)).toThrow(RangeError);
  });
});

describe('food catalogue search service', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('returns no results for a blank query without requesting the catalogue', async () => {
    await expect(searchFoodCatalog({ query: '   ' })).resolves.toEqual([]);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('trims the query and forwards bounded search options', async () => {
    const result = [{
      id: 'food-id',
      slug: 'plain-dosa',
      category: 'grain',
      preparation_state: 'prepared',
      dietary_classification: 'vegan',
      display_name: 'Plain dosa',
      name_en: 'Plain dosa',
      name_hi: 'सादा डोसा',
      name_mr: 'साधा डोसा',
    }];
    rpcMock.mockResolvedValue({ data: result, error: null });

    await expect(searchFoodCatalog({
      query: ' dosa ',
      language: 'mr',
      category: 'grain',
      dietaryClassification: 'vegan',
      limit: 5,
      offset: 10,
    })).resolves.toEqual(result);

    expect(rpcMock).toHaveBeenCalledWith('search_food_catalog', {
      p_query: 'dosa',
      p_language: 'mr',
      p_category: 'grain',
      p_dietary_classification: 'vegan',
      p_limit: 5,
      p_offset: 10,
    });
  });

  it('rejects invalid pagination and surfaces database errors', async () => {
    await expect(searchFoodCatalog({ query: 'roti', limit: 51 })).rejects.toThrow(RangeError);
    expect(rpcMock).not.toHaveBeenCalled();

    const databaseError = new Error('Database unavailable');
    rpcMock.mockResolvedValue({ data: null, error: databaseError });
    await expect(searchFoodCatalog({ query: 'roti' })).rejects.toBe(databaseError);
  });
});
