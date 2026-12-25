import { requireSupabase } from '@/lib/supabase';
import { withRequestTimeout } from '@/lib/request-timeout';
import { getLocalLogDate } from '@/features/meals/meal-date';

const READ_TIMEOUT_MS = 20_000;

export type InsightDay = {
  date: string;
  meals: number;
  calories: number;
  proteinG: number;
  fibreG: number;
};

export type NutritionInsights = {
  today: string;
  streakDays: number;
  loggedDays: number;
  mealItemsLogged: number;
  daily: InsightDay[];
};

export class PremiumRequiredError extends Error {
  constructor() {
    super('premium_required');
    this.name = 'PremiumRequiredError';
  }
}

type RawInsightDay = {
  date: string;
  meals: number;
  calories: number;
  protein_g: number;
  fibre_g: number;
};

function isInsightDay(value: unknown): value is RawInsightDay {
  if (!value || typeof value !== 'object') return false;
  const day = value as Record<string, unknown>;
  return (
    typeof day.date === 'string' &&
    typeof day.meals === 'number' &&
    typeof day.calories === 'number' &&
    typeof day.protein_g === 'number' &&
    typeof day.fibre_g === 'number'
  );
}

/**
 * Server-enforced Premium data: the RPC raises 'premium_required' for
 * non-premium callers, so a stale client flag can never unlock insights.
 */
export async function fetchNutritionInsights(): Promise<NutritionInsights> {
  const { data, error } = await withRequestTimeout(
    // meal_logs.log_date is the user's local diary date, so the analysis
    // window must be anchored to the device's local today — a meal logged at
    // 1:00 am IST is already "today" locally while UTC is still yesterday.
    requireSupabase().rpc('get_nutrition_insights', { p_today: getLocalLogDate() }),
    READ_TIMEOUT_MS,
    'Loading nutrition insights timed out. Check your connection and try again.',
  );

  if (error) {
    if (error.message?.includes('premium_required')) throw new PremiumRequiredError();
    throw error;
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Nutrition insights were not returned by the database.');
  }

  const payload = data as Record<string, unknown>;
  const daily = Array.isArray(payload.daily) ? payload.daily.filter(isInsightDay) : [];

  return {
    today: typeof payload.today === 'string' ? payload.today : '',
    streakDays: typeof payload.streak_days === 'number' ? payload.streak_days : 0,
    loggedDays: typeof payload.logged_days === 'number' ? payload.logged_days : 0,
    mealItemsLogged: typeof payload.meal_items_logged === 'number' ? payload.meal_items_logged : 0,
    daily: daily.map((day) => ({
      date: day.date,
      meals: day.meals,
      calories: day.calories,
      proteinG: day.protein_g,
      fibreG: day.fibre_g,
    })),
  };
}
