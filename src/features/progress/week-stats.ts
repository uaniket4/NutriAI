import type { InsightDay, NutritionInsights } from '@/features/progress/insights-service';

export type WeekDay = {
  date: string;
  meals: number;
  calories: number;
  proteinG: number;
  fibreG: number;
};

export type WeekStats = {
  /** Oldest → newest, always 7 entries. */
  days: WeekDay[];
  loggedDays: number;
  meals: number;
  calories: number;
  proteinG: number;
  fibreG: number;
  /** Averages per logged day; null when nothing was logged. */
  avgProteinG: number | null;
  avgFibreG: number | null;
};

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dayAt(today: string, offsetDays: number): string {
  const base = new Date(`${today}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return dateKey(base);
}

function collectWeek(today: string, startOffset: number, byDate: Map<string, InsightDay>): WeekStats {
  const days: WeekDay[] = [];
  for (let i = 6 + startOffset; i >= startOffset; i -= 1) {
    const date = dayAt(today, -i);
    const hit = byDate.get(date);
    days.push({
      date,
      meals: hit?.meals ?? 0,
      calories: hit?.calories ?? 0,
      proteinG: hit?.proteinG ?? 0,
      fibreG: hit?.fibreG ?? 0,
    });
  }

  const logged = days.filter((day) => day.meals > 0);
  const sum = (pick: (day: WeekDay) => number) => logged.reduce((total, day) => total + pick(day), 0);
  const proteinG = sum((day) => day.proteinG);
  const fibreG = sum((day) => day.fibreG);

  return {
    days,
    loggedDays: logged.length,
    meals: days.reduce((total, day) => total + day.meals, 0),
    calories: sum((day) => day.calories),
    proteinG,
    fibreG,
    avgProteinG: logged.length > 0 ? proteinG / logged.length : null,
    avgFibreG: logged.length > 0 ? fibreG / logged.length : null,
  };
}

/** Rolling 7-day windows ending today and the 7 days before that. */
export function buildWeekStats(insights: NutritionInsights): { thisWeek: WeekStats; lastWeek: WeekStats } {
  const byDate = new Map(insights.daily.map((day) => [day.date, day]));
  return {
    thisWeek: collectWeek(insights.today, 0, byDate),
    lastWeek: collectWeek(insights.today, 7, byDate),
  };
}

export type TrendDirection = 'up' | 'down' | 'steady' | 'unknown';

/** Compares two per-logged-day averages; 'unknown' when there is no baseline. */
export function trendDirection(current: number | null, previous: number | null): TrendDirection {
  if (current === null || previous === null || previous === 0) return 'unknown';
  const change = (current - previous) / previous;
  if (Math.abs(change) < 0.05) return 'steady';
  return change > 0 ? 'up' : 'down';
}
