import type { FoodLanguage, NutritionAmounts, NutritionPer100g } from '@/features/food-catalog/food-types';

const numberLocales: Record<FoodLanguage, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};
const devanagariDigits = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

function scaleNutrient(value: number | null, grams: number, nutrient: string): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${nutrient} per 100 g must be a finite non-negative number or null.`);
  }

  const scaled = (value * grams) / 100;
  if (!Number.isFinite(scaled)) {
    throw new RangeError(`${nutrient} amount is outside the supported numeric range.`);
  }
  return scaled;
}

export function calculateNutrition(per100g: NutritionPer100g, grams: number): NutritionAmounts {
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new RangeError('Serving weight must be a finite positive number.');
  }

  return {
    energyKcal: scaleNutrient(per100g.energyKcal, grams, 'Energy'),
    proteinG: scaleNutrient(per100g.proteinG, grams, 'Protein'),
    carbohydratesG: scaleNutrient(per100g.carbohydratesG, grams, 'Carbohydrates'),
    fatG: scaleNutrient(per100g.fatG, grams, 'Fat'),
    fiberG: scaleNutrient(per100g.fiberG, grams, 'Fiber'),
    sugarsG: scaleNutrient(per100g.sugarsG, grams, 'Sugars'),
    sodiumMg: scaleNutrient(per100g.sodiumMg, grams, 'Sodium'),
  };
}

export function formatNutritionValue(value: number | null, language: FoodLanguage = 'en'): string {
  if (value === null) return '-';
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError('Nutrition display value must be finite and non-negative, or null.');
  }
  const formatted = new Intl.NumberFormat(numberLocales[language], { maximumFractionDigits: 1 }).format(value);
  if (language === 'en') return formatted;
  return formatted.replace(/[0-9]/g, (digit) => devanagariDigits[Number(digit)]);
}
