import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  aggregateCoachDays,
  buildCoachContext,
  buildCoachSystemPrompt,
  buildCoachUserPrompt,
  estimateNutritionTargets,
  lastNDays,
  type CoachMealItem,
  type CoachProfile,
} from '@/features/coach/coach-context';

const edgeUrl = new URL(
  '../supabase/functions/nutrition-coach/index.ts',
  import.meta.url,
);
const edgeSource = readFileSync(edgeUrl, 'utf8').replace(/\r\n/g, '\n');

const profile: CoachProfile = {
  displayName: 'Aanya',
  dateOfBirth: '1995-06-15',
  sex: 'female',
  heightCm: 165,
  weightKg: 60,
  goal: 'maintain_weight',
  activityLevel: 'moderate',
  dietaryPreference: 'vegetarian',
  allergies: ['peanuts'],
  exclusions: [],
};

const item = (overrides: Partial<CoachMealItem> = {}): CoachMealItem => ({
  logDate: '2026-12-20',
  mealType: 'lunch',
  foodName: 'Dal',
  quantityGrams: 200,
  calories: 300,
  protein: 15,
  carbohydrates: 40,
  fat: 8,
  fibre: 10,
  ...overrides,
});

describe('estimateNutritionTargets', () => {
  it('returns null when required inputs are missing', () => {
    expect(estimateNutritionTargets({ ...profile, heightCm: null }, '2026-12-20')).toBeNull();
    expect(estimateNutritionTargets({ ...profile, weightKg: null }, '2026-12-20')).toBeNull();
    expect(estimateNutritionTargets({ ...profile, activityLevel: null }, '2026-12-20')).toBeNull();
    expect(estimateNutritionTargets({ ...profile, dateOfBirth: null }, '2026-12-20')).toBeNull();
    expect(estimateNutritionTargets({ ...profile, dateOfBirth: 'not-a-date' }, '2026-12-20')).toBeNull();
  });

  it('produces deterministic, goal-ordered targets', () => {
    const maintain = estimateNutritionTargets(profile, '2026-12-20');
    const lose = estimateNutritionTargets({ ...profile, goal: 'lose_weight' }, '2026-12-20');
    const gain = estimateNutritionTargets({ ...profile, goal: 'gain_weight' }, '2026-12-20');
    expect(maintain).not.toBeNull();
    expect(lose!.calories).toBeLessThan(maintain!.calories);
    expect(gain!.calories).toBeGreaterThan(maintain!.calories);
    expect(estimateNutritionTargets(profile, '2026-12-20')).toEqual(maintain);
  });
});

describe('aggregateCoachDays', () => {
  it('sums nutrients per day and keeps empty days', () => {
    const days = aggregateCoachDays(
      [item(), item({ calories: 100, protein: 5 }), item({ logDate: '2026-12-19', calories: 500 })],
      ['2026-12-19', '2026-12-20', '2026-12-21'],
    );
    expect(days).toHaveLength(3);
    expect(days[0]).toMatchObject({ date: '2026-12-19', calories: 500, itemCount: 1 });
    expect(days[1]).toMatchObject({ date: '2026-12-20', calories: 400, protein: 20, itemCount: 2 });
    expect(days[2]).toMatchObject({ date: '2026-12-21', calories: null, itemCount: 0 });
  });

  it('returns null totals when a nutrient snapshot is missing', () => {
    const days = aggregateCoachDays([item({ calories: null })], ['2026-12-20']);
    expect(days[0].calories).toBeNull();
    expect(days[0].protein).toBe(15);
  });
});

describe('buildCoachContext', () => {
  it('aggregates a 7-day window with averages and today summary', () => {
    const context = buildCoachContext({
      today: '2026-12-20',
      language: 'en',
      profile,
      items: [item(), item({ logDate: '2026-12-19', calories: 500, protein: 30 })],
      catalogueFoods: ['Dal', 'Roti'],
    });
    expect(context.days).toHaveLength(7);
    expect(context.daysLogged).toBe(2);
    expect(context.todaySummary?.calories).toBe(300);
    expect(context.averages.protein).not.toBeNull();
    expect(context.targets?.basis).toBe('estimated');
    expect(context.profile.allergies).toEqual(['peanuts']);
    expect(context.catalogueFoods).toEqual(['Dal', 'Roti']);
  });

  it('handles a user with no logs and no profile', () => {
    const context = buildCoachContext({ today: '2026-12-20', language: 'hi', profile: null, items: [] });
    expect(context.daysLogged).toBe(0);
    expect(context.targets).toBeNull();
    expect(context.todaySummary?.itemCount).toBe(0);
    expect(context.averages.calories).toBeNull();
  });
});

describe('coach prompts', () => {
  it('names the reply language and includes safety rules', () => {
    expect(buildCoachSystemPrompt('hi')).toContain('Hindi');
    expect(buildCoachSystemPrompt('mr')).toContain('Marathi');
    expect(buildCoachSystemPrompt('en')).toContain('English');
    const prompt = buildCoachSystemPrompt('en');
    expect(prompt).toContain('allergies');
    expect(prompt).toContain('catalogue');
    expect(prompt).toContain('medical');
  });

  it('embeds the question and context JSON in the user prompt', () => {
    const context = buildCoachContext({ today: '2026-12-20', language: 'en', profile, items: [] });
    const prompt = buildCoachUserPrompt(context, 'How much protein today?');
    expect(prompt).toContain('How much protein today?');
    expect(prompt).toContain('"protein"');
    expect(prompt).toContain('Context JSON');
  });
});

describe('lastNDays', () => {
  it('returns a contiguous UTC window ending today', () => {
    expect(lastNDays('2026-12-20', 3)).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
  });
});

describe('nutrition-coach edge function (static assertions)', () => {
  it('verifies the bearer token before loading data', () => {
    expect(edgeSource).toContain('supabase.auth.getUser(bearerToken)');
    expect(edgeSource.indexOf('auth.getUser')).toBeLessThan(edgeSource.indexOf('await loadCoachData'));
  });

  it('derives user id from the verified session, never from the request body', () => {
    expect(edgeSource).toContain('userData.user.id');
    expect(edgeSource).toContain("keys.join(',') !== 'language,message'");
    expect(edgeSource).not.toMatch(/body\.user_?id/);
  });

  it('loads only the authenticated user\'s data through the user-scoped client', () => {
    expect(edgeSource).toContain(".eq('user_id', userId)");
    expect(edgeSource).toContain('global: { headers: { Authorization: `Bearer ${bearerToken}` } }');
    expect(edgeSource).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('rejects malformed requests and caps input size', () => {
    expect(edgeSource).toContain('MAX_MESSAGE_CHARS');
    expect(edgeSource).toContain('MAX_REQUEST_BYTES');
    expect(edgeSource).toContain("keys.join(',') !== 'language,message'");
  });

  it('calls the model provider with a timeout and returns only the reply text', () => {
    expect(edgeSource).toContain('AbortController');
    expect(edgeSource).toContain('PROVIDER_TIMEOUT_MS');
    expect(edgeSource).toContain('max_tokens');
    expect(edgeSource).toContain('jsonResponse({ reply }, 200)');
  });
});
