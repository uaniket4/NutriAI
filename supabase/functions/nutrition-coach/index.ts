// @ts-expect-error Supabase Edge Functions resolve this Deno URL import at deployment.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'; // eslint-disable-line import/no-unresolved

import {
  buildCoachContext,
  buildCoachConversationPrompt,
  buildCoachSystemPrompt,
  buildCoachUserPrompt,
  type CoachHistoryMessage,
  type CoachMealItem,
  type CoachProfile,
} from '../../../src/features/coach/coach-context.ts';
import { extractProviderUsage, type ProviderUsage } from '../../../src/lib/provider-usage.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_MESSAGE_CHARS = 1_000;
const MAX_TITLE_CHARS = 120;
const MAX_MODEL_OUTPUT_CHARS = 8_000;
// Staging-configurable via secrets; sane defaults when unset.
const MODEL = Deno.env.get('COACH_MODEL') ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const PROVIDER_TIMEOUT_MS = Number(Deno.env.get('COACH_PROVIDER_TIMEOUT_MS')) || 60_000;
const DAILY_INFERENCE_LIMIT = Number(Deno.env.get('COACH_DAILY_LIMIT')) || 50;
const HISTORY_FETCH_LIMIT = 12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

type ServiceClient = ReturnType<typeof createClient>;

type CoachLanguage = 'en' | 'hi' | 'mr';
type EdgeErrorCode =
  | 'INVALID_REQUEST'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'PROCESSING'
  | 'PROVIDER_UNAVAILABLE'
  | 'PERSISTENCE_FAILED'
  | 'RATE_LIMITED';

class EdgeRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: EdgeErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    throw new EdgeRequestError(413, 'INVALID_REQUEST', 'Request body is too large.');
  }
  if (!request.body) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body is required.');
  }
  const text = await request.text();
  if (text.length > MAX_REQUEST_BYTES) {
    throw new EdgeRequestError(413, 'INVALID_REQUEST', 'Request body is too large.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.');
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isLanguage(value: unknown): value is CoachLanguage {
  return value === 'en' || value === 'hi' || value === 'mr';
}

function requireString(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key];
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', `A valid ${key} is required.`);
  }
  return value.trim();
}

function optionalString(body: Record<string, unknown>, key: string, max: number): string | null {
  const value = body[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', `Invalid ${key}.`);
  }
  return value.trim() || null;
}

function requireUuid(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (!isUuid(value)) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', `A valid ${key} is required.`);
  }
  return value;
}

type CoachAction =
  | { action: 'chat'; message: string; language: CoachLanguage }
  | { action: 'list' }
  | { action: 'create'; title: string | null }
  | { action: 'messages'; conversationId: string }
  | { action: 'send'; conversationId: string; clientMessageId: string; message: string; language: CoachLanguage }
  | { action: 'delete'; conversationId: string };

const ACTION_KEYS: Record<string, string[]> = {
  chat: ['action', 'language', 'message'],
  list: ['action'],
  create: ['action', 'title'],
  messages: ['action', 'conversation_id'],
  send: ['action', 'client_message_id', 'conversation_id', 'language', 'message'],
  delete: ['action', 'conversation_id'],
};

// Legacy clients post {message, language} with no action; treat as 'chat'.
function parseCoachRequest(body: unknown): CoachAction {
  if (!isRecord(body)) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body must be a JSON object.');
  }
  const rawAction = body.action;
  const action = rawAction === undefined && 'message' in body ? 'chat' : rawAction;
  if (typeof action !== 'string' || !(action in ACTION_KEYS)) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unknown coach action.');
  }
  const keys = Object.keys(body);
  const allowed = action === 'chat' && rawAction === undefined
    ? ['language', 'message']
    : ACTION_KEYS[action];
  // Optional fields (e.g. title) may be omitted; required fields are enforced
  // by the require* helpers in each branch.
  if (!keys.every((key) => allowed.includes(key))) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unexpected request fields.');
  }

  switch (action) {
    case 'chat': {
      const message = requireString(body, 'message', MAX_MESSAGE_CHARS);
      const language = body.language;
      if (!isLanguage(language)) {
        throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unsupported language.');
      }
      return { action, message, language };
    }
    case 'list':
      return { action };
    case 'create':
      return { action, title: optionalString(body, 'title', MAX_TITLE_CHARS) };
    case 'messages':
      return { action, conversationId: requireUuid(body, 'conversation_id') };
    case 'send': {
      const language = body.language;
      if (!isLanguage(language)) {
        throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unsupported language.');
      }
      return {
        action,
        conversationId: requireUuid(body, 'conversation_id'),
        clientMessageId: requireUuid(body, 'client_message_id'),
        message: requireString(body, 'message', MAX_MESSAGE_CHARS),
        language,
      };
    }
    case 'delete':
      return { action, conversationId: requireUuid(body, 'conversation_id') };
    default:
      throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unknown coach action.');
  }
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

async function loadCoachData(
  userClient: ReturnType<typeof createClient>,
  userId: string,
  today: string,
  language: CoachLanguage,
): Promise<{ profile: CoachProfile | null; items: CoachMealItem[]; catalogueFoods: string[] }> {
  const windowStart = new Date(`${today}T00:00:00.000Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - 6);
  const startDate = windowStart.toISOString().slice(0, 10);

  const [profileResult, mealsResult, catalogueResult] = await Promise.all([
    userClient
      .from('profiles')
      .select('display_name,date_of_birth,sex,height_cm,current_weight_kg,goal,activity_level,dietary_preference,allergies,exclusions')
      .eq('user_id', userId)
      .maybeSingle(),
    userClient
      .from('meal_logs')
      .select('id,log_date,meal_type')
      .eq('user_id', userId)
      .gte('log_date', startDate)
      .lte('log_date', today),
    userClient
      .from('food_catalog_translations')
      .select('name,food_catalog_items!inner(is_active)')
      .eq('language_code', language)
      .eq('food_catalog_items.is_active', true),
  ]);

  if (profileResult.error) {
    console.error(JSON.stringify({ event: 'nutrition_coach.profile_load_failed', userId, error: profileResult.error.message }));
  }
  if (mealsResult.error) {
    console.error(JSON.stringify({ event: 'nutrition_coach.meals_load_failed', userId, error: mealsResult.error.message }));
  }
  if (catalogueResult.error) {
    console.error(JSON.stringify({ event: 'nutrition_coach.catalogue_load_failed', userId, error: catalogueResult.error.message }));
  }

  const profileRow = profileResult.data;
  const profile: CoachProfile | null = profileRow
    ? {
      displayName: profileRow.display_name ?? '',
      dateOfBirth: profileRow.date_of_birth ?? null,
      sex: (profileRow.sex as CoachProfile['sex']) ?? null,
      heightCm: profileRow.height_cm === null ? null : Number(profileRow.height_cm),
      weightKg: profileRow.current_weight_kg === null ? null : Number(profileRow.current_weight_kg),
      goal: (profileRow.goal as CoachProfile['goal']) ?? null,
      activityLevel: (profileRow.activity_level as CoachProfile['activityLevel']) ?? null,
      dietaryPreference: (profileRow.dietary_preference as CoachProfile['dietaryPreference']) ?? null,
      allergies: Array.isArray(profileRow.allergies) ? profileRow.allergies : [],
      exclusions: Array.isArray(profileRow.exclusions) ? profileRow.exclusions : [],
    }
    : null;

  type MealRow = { id: string; log_date: string; meal_type: string };
  type ItemRow = {
    meal_log_id: string;
    food_name_snapshot: string;
    quantity_grams: number;
    calories_snapshot: number | null;
    protein_snapshot: number | null;
    carbohydrates_snapshot: number | null;
    fat_snapshot: number | null;
    fibre_snapshot: number | null;
  };
  type TranslationRow = { name: string | null };

  const mealRows = (mealsResult.data ?? []) as MealRow[];
  const mealIds = mealRows.map((meal) => meal.id);
  const mealMeta = new Map<string, { logDate: string; mealType: string }>(
    mealRows.map((meal) => [meal.id, { logDate: meal.log_date, mealType: meal.meal_type }]),
  );

  let items: CoachMealItem[] = [];
  if (mealIds.length > 0) {
    const { data: itemRows, error: itemsError } = await userClient
      .from('meal_log_items')
      .select('meal_log_id,food_name_snapshot,quantity_grams,calories_snapshot,protein_snapshot,carbohydrates_snapshot,fat_snapshot,fibre_snapshot')
      .in('meal_log_id', mealIds);
    if (itemsError) {
      console.error(JSON.stringify({ event: 'nutrition_coach.items_load_failed', userId, error: itemsError.message }));
    } else {
      items = ((itemRows ?? []) as ItemRow[]).flatMap((row) => {
        const meta = mealMeta.get(row.meal_log_id);
        if (!meta) return [];
        return [{
          logDate: meta.logDate,
          mealType: meta.mealType as CoachMealItem['mealType'],
          foodName: row.food_name_snapshot,
          quantityGrams: Number(row.quantity_grams),
          calories: row.calories_snapshot === null ? null : Number(row.calories_snapshot),
          protein: row.protein_snapshot === null ? null : Number(row.protein_snapshot),
          carbohydrates: row.carbohydrates_snapshot === null ? null : Number(row.carbohydrates_snapshot),
          fat: row.fat_snapshot === null ? null : Number(row.fat_snapshot),
          fibre: row.fibre_snapshot === null ? null : Number(row.fibre_snapshot),
        }];
      });
    }
  }

  const catalogueFoods = ((catalogueResult.data ?? []) as TranslationRow[])
    .map((row) => row.name)
    .filter((name): name is string => typeof name === 'string');

  return { profile, items, catalogueFoods };
}

async function generateCoachReply(
  systemPrompt: string,
  userPrompt: string,
  accountId: string,
  apiToken: string,
): Promise<{ reply: string; usage: ProviderUsage | null }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: 500,
          temperature: 0.3,
        }),
      },
    );

    if (!response.ok) {
      throw new EdgeRequestError(
        503,
        'PROVIDER_UNAVAILABLE',
        response.status === 429
          ? 'The coach is temporarily rate-limited. Please try again later.'
          : 'The coach is temporarily unavailable. Please try again later.',
      );
    }

    const body: unknown = await response.json();
    if (!isRecord(body) || !isRecord(body.result)) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach returned an invalid response.');
    }
    const choices = body.result.choices;
    const message = Array.isArray(choices) && isRecord(choices[0]) && isRecord(choices[0].message)
      ? choices[0].message.content
      : null;
    if (typeof message !== 'string' || message.trim().length === 0) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach returned an invalid response.');
    }
    if (message.length > MAX_MODEL_OUTPUT_CHARS) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach returned an invalid response.');
    }
    return { reply: message.trim(), usage: extractProviderUsage(body) };
  } catch (error) {
    if (error instanceof EdgeRequestError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new EdgeRequestError(504, 'PROVIDER_UNAVAILABLE', 'The coach took too long to respond. Please try again.');
    }
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach is temporarily unavailable.');
  } finally {
    clearTimeout(timeoutId);
  }
}

function rpcError(error: { code?: string; message?: string }, fallback: string): EdgeRequestError {
  const message = typeof error.message === 'string' ? error.message : fallback;
  if (error.code === '42501') {
    return new EdgeRequestError(403, 'NOT_FOUND', message.includes('not found') ? 'Conversation not found.' : 'Access denied.');
  }
  if (error.code === '22023') {
    return new EdgeRequestError(400, 'INVALID_REQUEST', message);
  }
  return new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', fallback);
}

type UsageStatus =
  | 'completed'
  | 'provider_timeout'
  | 'provider_error'
  | 'persist_failed'
  | 'rate_limited'
  | 'duplicate_processing'
  | 'replay'
  | 'quota_unavailable';

// Telemetry is best-effort: a logging failure must never break chat.
async function recordCoachUsage(
  serviceClient: ServiceClient,
  event: {
    userId: string;
    conversationId?: string | null;
    messageId?: string | null;
    status: UsageStatus;
    latencyMs?: number | null;
    errorCategory?: string | null;
    usage?: ProviderUsage | null;
  },
): Promise<void> {
  try {
    const { error } = await serviceClient.rpc('record_coach_usage', {
      p_user_id: event.userId,
      p_conversation_id: event.conversationId ?? null,
      p_message_id: event.messageId ?? null,
      p_model: MODEL,
      p_status: event.status,
      p_latency_ms: event.latencyMs ?? null,
      p_error_category: event.errorCategory ?? null,
      p_provider_prompt_tokens: event.usage?.promptTokens ?? null,
      p_provider_completion_tokens: event.usage?.completionTokens ?? null,
      p_provider_neurons: event.usage?.neurons ?? null,
    });
    if (error) {
      console.error(JSON.stringify({ event: 'nutrition_coach.usage_record_failed', error: error.message }));
    }
  } catch (error) {
    console.error(JSON.stringify({ event: 'nutrition_coach.usage_record_failed', error: String(error) }));
  }
}

function providerErrorCategory(error: unknown): 'provider_timeout' | 'provider_error' {
  return error instanceof EdgeRequestError && error.status === 504
    ? 'provider_timeout'
    : 'provider_error';
}

async function handleStatelessChat(
  userClient: ServiceClient,
  serviceClient: ServiceClient | null,
  userId: string,
  input: { message: string; language: CoachLanguage },
  accountId: string,
  apiToken: string,
): Promise<Response> {
  if (serviceClient) {
    const reservation = await reserveInference(serviceClient, userId);
    if (reservation === 'limit') {
      await recordCoachUsage(serviceClient, { userId, status: 'rate_limited' });
      throw new EdgeRequestError(429, 'RATE_LIMITED', 'Daily coach limit reached. Try again tomorrow.');
    }
    if (reservation === 'unavailable') {
      await recordCoachUsage(serviceClient, { userId, status: 'quota_unavailable' });
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach is temporarily unavailable. Please try again.');
    }
    const startedAt = Date.now();
    try {
      const today = todayUtc();
      const { profile, items, catalogueFoods } = await loadCoachData(userClient, userId, today, input.language);
      const context = buildCoachContext({ today, language: input.language, profile, items, catalogueFoods });
      const { reply, usage } = await generateCoachReply(
        buildCoachSystemPrompt(input.language),
        buildCoachUserPrompt(context, input.message),
        accountId,
        apiToken,
      );
      await recordCoachUsage(serviceClient, {
        userId,
        status: 'completed',
        latencyMs: Date.now() - startedAt,
        usage,
      });
      console.log(JSON.stringify({ event: 'nutrition_coach.reply', userId, language: input.language, daysLogged: context.daysLogged }));
      return jsonResponse({ reply }, 200);
    } catch (error) {
      await recordCoachUsage(serviceClient, {
        userId,
        status: providerErrorCategory(error),
        latencyMs: Date.now() - startedAt,
        errorCategory: error instanceof EdgeRequestError ? error.code : 'UNKNOWN',
      });
      throw error;
    }
  }

  const today = todayUtc();
  const { profile, items, catalogueFoods } = await loadCoachData(userClient, userId, today, input.language);
  const context = buildCoachContext({ today, language: input.language, profile, items, catalogueFoods });
  const { reply } = await generateCoachReply(
    buildCoachSystemPrompt(input.language),
    buildCoachUserPrompt(context, input.message),
    accountId,
    apiToken,
  );
  console.log(JSON.stringify({ event: 'nutrition_coach.reply', userId, language: input.language, daysLogged: context.daysLogged }));
  return jsonResponse({ reply }, 200);
}

// Quota enforcement is fail-closed: only an explicit 'reserved' result permits
// inference. RPC errors, timeouts and malformed responses are retried once
// (bounded) and then deny the request — an infrastructure outage must never
// silently disable the daily limit.
async function reserveInference(
  serviceClient: ServiceClient,
  userId: string,
): Promise<'reserved' | 'limit' | 'unavailable'> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const { data, error } = await serviceClient.rpc('reserve_coach_inference', {
        p_user_id: userId,
        p_limit: DAILY_INFERENCE_LIMIT,
      });
      if (error) {
        console.error(JSON.stringify({ event: 'nutrition_coach.quota_failed', userId, attempt, error: error.message }));
      } else if (data === 'reserved' || data === 'limit') {
        return data;
      } else {
        console.error(JSON.stringify({ event: 'nutrition_coach.quota_failed', userId, attempt, error: `unexpected_result:${String(data)}` }));
      }
    } catch (error) {
      console.error(JSON.stringify({ event: 'nutrition_coach.quota_failed', userId, attempt, error: String(error) }));
    }
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return 'unavailable';
}

type CoachMessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: string;
  client_message_id: string | null;
  response_to_message_id: string | null;
  created_at: string;
};

async function handlePersistentSend(
  userClient: ServiceClient,
  serviceClient: ServiceClient | null,
  userId: string,
  input: { conversationId: string; clientMessageId: string; message: string; language: CoachLanguage },
  accountId: string,
  apiToken: string,
): Promise<Response> {
  if (!serviceClient) {
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach is not configured.');
  }

  // 1-2. Persist the user message idempotently (ownership enforced by RPC).
  const { data: sendRows, error: sendError } = await userClient.rpc('send_coach_message', {
    p_conversation_id: input.conversationId,
    p_client_message_id: input.clientMessageId,
    p_content: input.message,
  });
  if (sendError) throw rpcError(sendError, 'Could not send the message.');
  const sendRow = Array.isArray(sendRows) ? sendRows[0] : sendRows;
  const messageId = sendRow?.message_id as string | undefined;
  if (!messageId) {
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Could not send the message.');
  }

  // 3-7. Claim the message for inference (service-role RPC, ownership via userId).
  const { data: claimRows, error: claimError } = await serviceClient.rpc('claim_coach_message', {
    p_message_id: messageId,
    p_user_id: userId,
  });
  if (claimError) {
    console.error(JSON.stringify({ event: 'nutrition_coach.claim_failed', userId, messageId, error: claimError.message }));
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Could not process the message.');
  }
  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  const claimStatus = claim?.claim_status as string | undefined;

  if (claimStatus === 'completed') {
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: 'replay',
    });
    return jsonResponse({ status: 'completed', reply: claim?.reply ?? '', message_id: messageId }, 200);
  }
  if (claimStatus === 'processing' || claimStatus === 'pending') {
    // Another invocation owns the claim: never trigger a second inference.
    // The client polls messages for the outcome.
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: 'duplicate_processing',
    });
    return jsonResponse({ status: 'processing', message_id: messageId }, 200);
  }
  if (claimStatus === 'failed') {
    // Lost a race to a failure transition; surface it so the client can retry.
    return jsonResponse({ status: 'failed', message_id: messageId }, 200);
  }
  if (claimStatus !== 'accepted') {
    throw new EdgeRequestError(404, 'NOT_FOUND', 'Message not found.');
  }

  // Daily inference quota: only reached on a fresh 'accepted' claim, so
  // replays and duplicate-processing requests never consume quota.
  const reservation = await reserveInference(serviceClient, userId);
  if (reservation === 'limit') {
    await serviceClient.rpc('fail_coach_message', { p_message_id: messageId, p_user_id: userId });
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: 'rate_limited',
    });
    throw new EdgeRequestError(429, 'RATE_LIMITED', 'Daily coach limit reached. Try again tomorrow.');
  }
  if (reservation === 'unavailable') {
    // Fail closed: no inference without a successful reservation. Mark the
    // message failed (best-effort) so the client can retry the same
    // client_message_id once quota infrastructure recovers.
    await serviceClient.rpc('fail_coach_message', { p_message_id: messageId, p_user_id: userId });
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: 'quota_unavailable',
    });
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach is temporarily unavailable. Please try again.');
  }

  // 8-11. Rebuild authoritative nutrition context + bounded history, infer.
  const inferenceStartedAt = Date.now();
  let reply: string;
  let providerUsage: ProviderUsage | null = null;
  try {
    const today = todayUtc();
    const [{ profile, items, catalogueFoods }, historyRows] = await Promise.all([
      loadCoachData(userClient, userId, today, input.language),
      fetchConversationHistory(userClient, input.conversationId, messageId),
    ]);
    const context = buildCoachContext({ today, language: input.language, profile, items, catalogueFoods });
    const generated = await generateCoachReply(
      buildCoachSystemPrompt(input.language),
      buildCoachConversationPrompt(context, historyRows, input.message),
      accountId,
      apiToken,
    );
    reply = generated.reply;
    providerUsage = generated.usage;
  } catch (error) {
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: providerErrorCategory(error),
      latencyMs: Date.now() - inferenceStartedAt,
      errorCategory: error instanceof EdgeRequestError ? error.code : 'UNKNOWN',
    });
    const failResult = await serviceClient.rpc('fail_coach_message', {
      p_message_id: messageId,
      p_user_id: userId,
    });
    if (failResult.error) {
      console.error(JSON.stringify({ event: 'nutrition_coach.fail_mark_failed', userId, messageId, error: failResult.error.message }));
    }
    throw error;
  }

  // 12-13. Persist the assistant reply before reporting success.
  const { data: doneRows, error: doneError } = await serviceClient.rpc('complete_coach_message', {
    p_message_id: messageId,
    p_user_id: userId,
    p_reply: reply,
  });
  const done = Array.isArray(doneRows) ? doneRows[0] : doneRows;
  const doneStatus = done?.status as string | undefined;
  if (doneError || doneStatus !== 'completed') {
    console.error(JSON.stringify({
      event: 'nutrition_coach.persist_failed',
      userId,
      messageId,
      status: doneStatus ?? 'error',
      error: doneError?.message ?? null,
    }));
    await recordCoachUsage(serviceClient, {
      userId,
      conversationId: input.conversationId,
      messageId,
      status: 'persist_failed',
      latencyMs: Date.now() - inferenceStartedAt,
      usage: providerUsage,
    });
    throw new EdgeRequestError(503, 'PERSISTENCE_FAILED', 'The coach answered but could not save the reply. Please retry.');
  }

  await recordCoachUsage(serviceClient, {
    userId,
    conversationId: input.conversationId,
    messageId,
    status: 'completed',
    latencyMs: Date.now() - inferenceStartedAt,
    usage: providerUsage,
  });
  console.log(JSON.stringify({
    event: 'nutrition_coach.persistent_reply',
    userId,
    conversationId: input.conversationId,
    messageId,
    language: input.language,
  }));
  return jsonResponse({ status: 'completed', reply, message_id: messageId }, 200);
}

async function fetchConversationHistory(
  userClient: ServiceClient,
  conversationId: string,
  currentMessageId: string,
): Promise<CoachHistoryMessage[]> {
  const { data, error } = await userClient.rpc('get_coach_messages', {
    p_conversation_id: conversationId,
    p_limit: HISTORY_FETCH_LIMIT,
  });
  if (error) {
    console.error(JSON.stringify({ event: 'nutrition_coach.history_failed', conversationId, error: error.message }));
    return [];
  }
  const rows = (Array.isArray(data) ? data : []) as CoachMessageRow[];
  return rows
    .filter((row) => row.id !== currentMessageId && row.status === 'completed')
    .map((row) => ({ role: row.role, content: row.content }));
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: { code: 'INVALID_REQUEST', message: 'Use POST for coach messages.' } }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const cloudflareAccountId = Deno.env.get('CLOUDFLARE_ACCOUNT_ID');
    const cloudflareApiToken = Deno.env.get('CLOUDFLARE_API_TOKEN');
    if (!supabaseUrl || !supabaseAnonKey || !cloudflareAccountId || !cloudflareApiToken) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'The coach is not configured.');
    }

    const authorization = request.headers.get('authorization');
    const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearerToken) {
      throw new EdgeRequestError(401, 'UNAUTHORIZED', 'Sign in before using the coach.');
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    });
    const { data: userData, error: authError } = await supabase.auth.getUser(bearerToken);
    if (authError || !userData.user) {
      throw new EdgeRequestError(401, 'UNAUTHORIZED', 'Your session expired. Sign in again.');
    }

    const input = parseCoachRequest(await readJsonBody(request));
    const userId = userData.user.id;
    const serviceClient = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
      : null;

    switch (input.action) {
      case 'list': {
        const { data, error } = await supabase.rpc('list_coach_conversations');
        if (error) throw rpcError(error, 'Could not load conversations.');
        return jsonResponse({ conversations: data ?? [] }, 200);
      }
      case 'create': {
        const { data, error } = await supabase.rpc('create_coach_conversation', {
          p_title: input.title,
        });
        if (error) throw rpcError(error, 'Could not create the conversation.');
        return jsonResponse({ conversation_id: data }, 200);
      }
      case 'messages': {
        const { data, error } = await supabase.rpc('get_coach_messages', {
          p_conversation_id: input.conversationId,
          p_limit: 100,
        });
        if (error) throw rpcError(error, 'Could not load messages.');
        return jsonResponse({ messages: data ?? [] }, 200);
      }
      case 'delete': {
        const { data, error } = await supabase.rpc('delete_coach_conversation', {
          p_conversation_id: input.conversationId,
        });
        if (error) throw rpcError(error, 'Could not delete the conversation.');
        return jsonResponse({ deleted: data === true }, 200);
      }
      case 'chat':
        return await handleStatelessChat(
          supabase,
          serviceClient,
          userId,
          input,
          cloudflareAccountId,
          cloudflareApiToken,
        );
      case 'send':
        return await handlePersistentSend(
          supabase,
          serviceClient,
          userId,
          input,
          cloudflareAccountId,
          cloudflareApiToken,
        );
    }
  } catch (error) {
    if (error instanceof EdgeRequestError) {
      return jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
    }
    return jsonResponse({
      error: {
        code: 'PROVIDER_UNAVAILABLE',
        message: 'The coach is temporarily unavailable. Please try again.',
      },
    }, 503);
  }
});
