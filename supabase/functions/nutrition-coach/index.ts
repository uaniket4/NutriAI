// @ts-expect-error Supabase Edge Functions resolve this Deno URL import at deployment.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'; // eslint-disable-line import/no-unresolved

import {
  buildCoachContext,
  buildCoachSystemPrompt,
  buildCoachUserPrompt,
  type CoachMealItem,
  type CoachProfile,
} from '../../../src/features/coach/coach-context.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_MESSAGE_CHARS = 1_000;
const MAX_MODEL_OUTPUT_CHARS = 8_000;
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const PROVIDER_TIMEOUT_MS = 60_000;
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

type CoachLanguage = 'en' | 'hi' | 'mr';
type EdgeErrorCode =
  | 'INVALID_REQUEST'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNAUTHORIZED';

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

function parseCoachRequest(body: unknown): { message: string; language: CoachLanguage } {
  if (!isRecord(body)) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body must be a JSON object.');
  }
  const keys = Object.keys(body).sort();
  if (keys.join(',') !== 'language,message') {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unexpected request fields.');
  }
  const { message, language } = body;
  if (typeof message !== 'string' || message.trim().length === 0 || message.length > MAX_MESSAGE_CHARS) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'A valid message is required.');
  }
  if (language !== 'en' && language !== 'hi' && language !== 'mr') {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Unsupported language.');
  }
  return { message: message.trim(), language };
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

async function loadCoachData(
  serviceClient: ReturnType<typeof createClient>,
  userId: string,
  today: string,
  language: CoachLanguage,
): Promise<{ profile: CoachProfile | null; items: CoachMealItem[]; catalogueFoods: string[] }> {
  const windowStart = new Date(`${today}T00:00:00.000Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - 6);
  const startDate = windowStart.toISOString().slice(0, 10);

  const [profileResult, mealsResult, catalogueResult] = await Promise.all([
    serviceClient
      .from('profiles')
      .select('display_name,date_of_birth,sex,height_cm,current_weight_kg,goal,activity_level,dietary_preference,allergies,exclusions')
      .eq('user_id', userId)
      .maybeSingle(),
    serviceClient
      .from('meal_logs')
      .select('id,log_date,meal_type')
      .eq('user_id', userId)
      .gte('log_date', startDate)
      .lte('log_date', today),
    serviceClient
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
    const { data: itemRows, error: itemsError } = await serviceClient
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
): Promise<string> {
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
    return message.trim();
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
    const today = todayUtc();
    // All reads go through the user-scoped client: RLS enforces ownership of
    // profiles and meal data, and catalogue tables are readable by authenticated.
    const { profile, items, catalogueFoods } = await loadCoachData(
      supabase,
      userData.user.id,
      today,
      input.language,
    );
    const context = buildCoachContext({
      today,
      language: input.language,
      profile,
      items,
      catalogueFoods,
    });

    const reply = await generateCoachReply(
      buildCoachSystemPrompt(input.language),
      buildCoachUserPrompt(context, input.message),
      cloudflareAccountId,
      cloudflareApiToken,
    );

    console.log(JSON.stringify({
      event: 'nutrition_coach.reply',
      userId: userData.user.id,
      language: input.language,
      daysLogged: context.daysLogged,
    }));
    return jsonResponse({ reply }, 200);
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
