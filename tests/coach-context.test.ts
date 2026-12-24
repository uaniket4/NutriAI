import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  aggregateCoachDays,
  buildCoachContext,
  buildCoachConversationPrompt,
  buildCoachSystemPrompt,
  buildCoachUserPrompt,
  COACH_HISTORY_LIMIT,
  estimateNutritionTargets,
  lastNDays,
  type CoachHistoryMessage,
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

describe('buildCoachConversationPrompt', () => {
  const context = buildCoachContext({ today: '2026-12-20', language: 'en', profile, items: [] });
  const history: CoachHistoryMessage[] = [
    { role: 'user', content: 'I want more protein' },
    { role: 'assistant', content: 'Your average is 16.8g' },
  ];

  it('includes bounded history labelled as non-authoritative context', () => {
    const prompt = buildCoachConversationPrompt(context, history, 'What about tonight?');
    expect(prompt).toContain('I want more protein');
    expect(prompt).toContain('Your average is 16.8g');
    expect(prompt).toContain('context only');
    expect(prompt).toContain('What about tonight?');
    expect(prompt).toContain('Authoritative current nutrition context JSON');
  });

  it('keeps only the most recent messages', () => {
    const long: CoachHistoryMessage[] = Array.from({ length: COACH_HISTORY_LIMIT + 5 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message ${i}`,
    }));
    const prompt = buildCoachConversationPrompt(context, long, 'q');
    expect(prompt).not.toContain('message 0\n');
    expect(prompt).toContain(`message ${COACH_HISTORY_LIMIT + 4}`);
  });

  it('truncates oversized history entries', () => {
    const prompt = buildCoachConversationPrompt(
      context,
      [{ role: 'user', content: 'x'.repeat(5_000) }],
      'q',
    );
    expect(prompt).not.toContain('x'.repeat(2_100));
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
    expect(edgeSource.indexOf('auth.getUser')).toBeLessThan(edgeSource.indexOf('parseCoachRequest(await readJsonBody'));
  });

  it('derives user id from the verified session, never from the request body', () => {
    expect(edgeSource).toContain('userData.user.id');
    expect(edgeSource).not.toMatch(/body\.user_?id/);
  });

  it('loads only the authenticated user\'s data through the user-scoped client', () => {
    expect(edgeSource).toContain(".eq('user_id', userId)");
    expect(edgeSource).toContain('global: { headers: { Authorization: `Bearer ${bearerToken}` } }');
  });

  it('keeps service-role usage server-side for lifecycle RPCs only', () => {
    expect(edgeSource).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(edgeSource).toContain("serviceClient.rpc('claim_coach_message'");
    expect(edgeSource).toContain("serviceClient.rpc('complete_coach_message'");
    expect(edgeSource).toContain("serviceClient.rpc('fail_coach_message'");
    // user-facing RPCs go through the user-scoped client
    expect(edgeSource).toContain("userClient.rpc('send_coach_message'");
    expect(edgeSource).toContain("supabase.rpc('list_coach_conversations'");
    expect(edgeSource).toContain("userClient.rpc('get_coach_messages'");
  });

  it('rejects malformed requests and caps input size', () => {
    expect(edgeSource).toContain('MAX_MESSAGE_CHARS');
    expect(edgeSource).toContain('MAX_REQUEST_BYTES');
    expect(edgeSource).toContain('Unexpected request fields');
    expect(edgeSource).toContain('requireUuid');
  });

  it('calls the model provider with a timeout and returns only the reply text', () => {
    expect(edgeSource).toContain('AbortController');
    expect(edgeSource).toContain('PROVIDER_TIMEOUT_MS');
    expect(edgeSource).toContain('max_tokens');
    expect(edgeSource).toContain('jsonResponse({ reply }, 200)');
  });

  it('persists the assistant reply before reporting success and fails honestly', () => {
    const completeIdx = edgeSource.indexOf("serviceClient.rpc('complete_coach_message'");
    const successIdx = edgeSource.indexOf("status: 'completed', reply, message_id");
    expect(completeIdx).toBeGreaterThan(-1);
    expect(successIdx).toBeGreaterThan(completeIdx);
    expect(edgeSource).toContain("serviceClient.rpc('fail_coach_message'");
    expect(edgeSource).toContain('PERSISTENCE_FAILED');
  });

  it('never invokes the model for non-accepted claims', () => {
    const claimIdx = edgeSource.indexOf("serviceClient.rpc('claim_coach_message'");
    const inferenceIdx = edgeSource.indexOf('generateCoachReply(', edgeSource.indexOf('handlePersistentSend'));
    const guardIdx = edgeSource.indexOf("claimStatus !== 'accepted'");
    expect(guardIdx).toBeGreaterThan(claimIdx);
    expect(guardIdx).toBeLessThan(inferenceIdx);
    expect(edgeSource).toContain("claimStatus === 'completed'");
    expect(edgeSource).toContain("claimStatus === 'processing'");
  });

  it('enforces the daily inference quota only after an accepted claim', () => {
    const guardIdx = edgeSource.indexOf("claimStatus !== 'accepted'");
    const sendBody = edgeSource.slice(edgeSource.indexOf('async function handlePersistentSend'));
    const reserveIdx = sendBody.indexOf('reserveInference(serviceClient, userId)');
    const inferenceIdx = sendBody.indexOf('generateCoachReply(');
    expect(reserveIdx).toBeGreaterThan(-1);
    expect(reserveIdx).toBeGreaterThan(sendBody.indexOf("claimStatus !== 'accepted'"));
    expect(reserveIdx).toBeLessThan(inferenceIdx);
    expect(edgeSource).toContain("p_limit: DAILY_INFERENCE_LIMIT");
    expect(edgeSource).toContain("'RATE_LIMITED'");
    expect(edgeSource).toContain('COACH_DAILY_LIMIT');
  });

  it('records usage events for every outcome without storing content', () => {
    for (const status of [
      'completed',
      'provider_timeout',
      'provider_error',
      'persist_failed',
      'rate_limited',
      'duplicate_processing',
      'replay',
    ]) {
      expect(edgeSource).toContain(`'${status}'`);
    }
    expect(edgeSource).toContain('status: providerErrorCategory(error)');
    // Telemetry RPC must never receive prompts or message content.
    const recordCall = edgeSource.slice(
      edgeSource.indexOf("serviceClient.rpc('record_coach_usage'"),
      edgeSource.indexOf('});', edgeSource.indexOf("serviceClient.rpc('record_coach_usage'")),
    );
    expect(recordCall).not.toContain('content');
    // provider_prompt_tokens is a numeric count, not prompt content.
    expect(recordCall).not.toMatch(/p_prompt(?!_tokens)|userPrompt|systemPrompt/);
    expect(recordCall).not.toContain('message:');
    // Best-effort: recording is wrapped so failures cannot break chat.
    expect(edgeSource).toContain('usage_record_failed');
  });

  it('supports staging-only failure injection via env overrides', () => {
    expect(edgeSource).toContain("Deno.env.get('COACH_MODEL')");
    expect(edgeSource).toContain("Deno.env.get('COACH_PROVIDER_TIMEOUT_MS')");
    expect(edgeSource).toContain("Deno.env.get('COACH_DAILY_LIMIT')");
  });
});
