import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildWeekStats, trendDirection } from '../src/features/progress/week-stats';
import type { NutritionInsights } from '../src/features/progress/insights-service';
import { messages } from '../src/i18n/translations';

const migrationSource = readFileSync(
  new URL('../supabase/migrations/20270101000000_nutrition_insights.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const serviceSource = readFileSync(
  new URL('../src/features/progress/insights-service.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const localDateSource = readFileSync(
  new URL('../supabase/migrations/20270103000000_insights_local_date.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const screenSource = readFileSync(
  new URL('../src/features/progress/ProgressScreen.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const storeSource = readFileSync(
  new URL('../src/features/premium/premium-store.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const purchasesSource = readFileSync(
  new URL('../src/features/premium/purchases-service.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

function insightsWith(daily: NutritionInsights['daily'], today = '2026-01-10'): NutritionInsights {
  return {
    today,
    streakDays: 0,
    loggedDays: daily.filter((day) => day.meals > 0).length,
    mealItemsLogged: daily.reduce((sum, day) => sum + day.meals, 0),
    daily,
  };
}

describe('get_nutrition_insights migration', () => {
  it('enforces premium server-side before reading meal data', () => {
    expect(migrationSource).toContain('security definer');
    expect(migrationSource).toContain('public.is_premium(v_user_id)');
    expect(migrationSource).toContain("raise exception 'premium_required'");
    // Service role must not bypass the entitlement check.
    expect(migrationSource).toContain(
      'revoke all on function public.get_nutrition_insights() from public, anon, service_role',
    );
    expect(migrationSource).toContain(
      'grant execute on function public.get_nutrition_insights() to authenticated',
    );
  });

  it('accepts the caller\'s local date so grouping follows meal_logs.log_date', () => {
    expect(localDateSource).toContain('p_today date default null');
    expect(localDateSource).toContain('coalesce(p_today');
    // The signature change requires drop + recreate, not or-replace.
    expect(localDateSource).toContain('drop function public.get_nutrition_insights()');
    expect(serviceSource).toContain('p_today: getLocalLogDate()');
    expect(serviceSource).toContain("from '@/features/meals/meal-date'");
  });

  it('aggregates only real meal-log snapshot columns', () => {
    expect(migrationSource).toContain('public.meal_logs');
    expect(migrationSource).toContain('public.meal_log_items');
    expect(migrationSource).toContain('calories_snapshot');
    expect(migrationSource).toContain('protein_snapshot');
    expect(migrationSource).toContain('fibre_snapshot');
    expect(migrationSource).not.toContain('mocks');
  });
});

describe('insights service and premium store', () => {
  it('calls the RPC with a request timeout and maps premium_required', () => {
    expect(serviceSource).toContain("rpc('get_nutrition_insights'");
    expect(serviceSource).toContain('withRequestTimeout');
    expect(serviceSource).toContain('premium_required');
    expect(serviceSource).toContain('PremiumRequiredError');
  });

  it('hydrates premium state from the server entitlement check', () => {
    expect(purchasesSource).toContain("rpc('is_premium'");
    expect(storeSource).toContain('fetchServerPremiumState');
    // Server truth wins over the client flag when reachable.
    expect(storeSource).toContain('server?.isPremium ?? client.isPremium');
  });
});

describe('ProgressScreen', () => {
  it('contains no mock data and gates insights behind premium', () => {
    expect(screenSource).not.toContain('@/mocks/dashboard');
    expect(screenSource).not.toContain('activityDays');
    expect(screenSource).toContain('useNutritionInsights');
    expect(screenSource).toContain('usePremium');
    expect(screenSource).toContain("router.push('/paywall')");
    // Server-side 'locked' (stale client flag) still shows the paywall card.
    expect(screenSource).toContain("state.status === 'locked'");
  });

  it('renders empty and error states instead of fabricated numbers', () => {
    expect(screenSource).toContain("type=\"empty\"");
    expect(screenSource).toContain("type=\"error\"");
    expect(screenSource).toContain("type=\"loading\"");
    expect(screenSource).not.toContain('6 days');
    expect(screenSource).not.toContain('64.2');
  });
});

describe('week stats', () => {
  it('splits rolling 7-day windows ending today', () => {
    // 21 days ending 2026-01-10; only the last 7 have logs.
    const dates: string[] = [];
    for (let i = 20; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(2026, 0, 10 - i));
      dates.push(d.toISOString().slice(0, 10));
    }
    const payload = insightsWith(
      dates.map((date, index) => ({
        date,
        meals: index >= 14 ? 2 : 0, // last 7 days logged
        calories: index >= 14 ? 2000 : 0,
        proteinG: index >= 14 ? 100 : 0,
        fibreG: index >= 14 ? 30 : 0,
      })),
    );
    const { thisWeek, lastWeek } = buildWeekStats(payload);
    expect(thisWeek.days).toHaveLength(7);
    expect(lastWeek.days).toHaveLength(7);
    expect(thisWeek.loggedDays).toBe(7);
    expect(lastWeek.loggedDays).toBe(0);
    expect(thisWeek.meals).toBe(14);
    expect(thisWeek.avgProteinG).toBeCloseTo(100);
    expect(lastWeek.avgProteinG).toBeNull();
  });

  it('computes trend direction with a dead band and no-baseline case', () => {
    expect(trendDirection(110, 100)).toBe('up');
    expect(trendDirection(90, 100)).toBe('down');
    expect(trendDirection(102, 100)).toBe('steady');
    expect(trendDirection(50, null)).toBe('unknown');
    expect(trendDirection(null, 50)).toBe('unknown');
    expect(trendDirection(50, 0)).toBe('unknown');
  });
});

describe('paywall benefits and insights strings', () => {
  it('drops the priority-access claim in every locale', () => {
    for (const language of ['en', 'hi', 'mr'] as const) {
      const benefits = messages[language].premium.benefits.join(' ');
      expect(benefits).not.toMatch(/priority access/i);
      expect(benefits).not.toContain('प्राथमिकता पहुंच');
      expect(benefits).not.toContain('प्राधान्य प्रवेश');
      expect(messages[language].premium.benefits).toHaveLength(3);
    }
  });

  it('keeps insights strings in sync across locales', () => {
    const enKeys = Object.keys(messages.en.insights).sort();
    for (const language of ['hi', 'mr'] as const) {
      expect(Object.keys(messages[language].insights).sort()).toEqual(enKeys);
    }
    // Interpolation placeholders must survive translation.
    for (const language of ['en', 'hi', 'mr'] as const) {
      expect(messages[language].insights.daysLogged).toContain('{count}');
      expect(messages[language].insights.mealsLoggedWeek).toContain('{count}');
    }
  });
});
