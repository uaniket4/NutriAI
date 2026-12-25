// @ts-expect-error Supabase Edge Functions resolve this Deno URL import at deployment.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'; // eslint-disable-line import/no-unresolved

import {
  RECOGNITION_OUTPUT_SCHEMA,
  parseRecognitionModelOutput,
  parseRecognitionRequest,
  stripCodeFences,
  type FoodLanguage,
  type RecognitionItem,
} from '../../../src/features/food-recognition/recognition-schema.ts';
import { computeRecognitionFingerprint } from '../../../src/features/food-recognition/request-fingerprint.ts';
import { extractProviderUsage, type ProviderUsage } from '../../../src/lib/provider-usage.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const MAX_REQUEST_BYTES = 800 * 1024;
const MAX_MODEL_OUTPUT_CHARS = 32_000;
const MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const COMPLETION_ATTEMPTS = 3;
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

type EdgeErrorCode =
  | 'ATTEMPT_LIMIT'
  | 'DAILY_LIMIT'
  | 'DUPLICATE_REQUEST'
  | 'INVALID_IMAGE'
  | 'PROVIDER_UNAVAILABLE'
  | 'RECONCILIATION_REQUIRED'
  | 'REQUEST_CONFLICT'
  | 'UNAUTHORIZED'
  | 'INVALID_REQUEST';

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

async function readRequestBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    throw new EdgeRequestError(413, 'INVALID_IMAGE', 'The photo is too large. Choose a smaller image.');
  }

  if (!request.body) {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body is required.');
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_REQUEST_BYTES) {
      await reader.cancel();
      throw new EdgeRequestError(413, 'INVALID_IMAGE', 'The photo is too large. Choose a smaller image.');
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(text);
  } catch {
    throw new EdgeRequestError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.');
  }
}

function languageInstruction(language: FoodLanguage): string {
  if (language === 'hi') return 'Write candidate food names, ingredient names, questions, and warnings in Hindi when possible.';
  if (language === 'mr') return 'Write candidate food names, ingredient names, questions, and warnings in Marathi when possible.';
  return 'Write candidate food names, ingredient names, questions, and warnings in English.';
}

function buildPrompt(language: FoodLanguage): string {
  return [
    'Inspect this meal photograph and return only structured food-recognition suggestions.',
    `Return exactly one JSON object matching this schema: ${JSON.stringify(RECOGNITION_OUTPUT_SCHEMA)}.`,
    'Prioritize Indian dishes and mixed meals. Identify only visible foods; do not assume a standard recipe.',
    'Return one item per distinct food visible on the plate (maximum 8 items). Do not merge separate dishes into a single item.',
    'If the plate is a composite meal such as a thali or combo, you may include one composite item with category prepared_dish whose ingredientCandidates list the components; still list the main components as separate items as well.',
    'Only use category prepared_dish for a single plated dish that is itself one recipe (e.g., paneer butter masala, biryani).',
    'Separate visually identified ingredients from inferred and uncertain ingredients using the required evidence field.',
    'Do not infer hidden ingredients, cooking fats, sauces, or exact recipes from appearance alone.',
    'Estimate a gram portion range only when defensible; otherwise set portionRange to null.',
    'Confidence is uncertainty about visual identification, not nutrition accuracy. Be conservative.',
    'Include missing information, useful clarification questions, and recognition warnings.',
    'Never return calories, macros, nutrient values, or medical advice.',
    'Do not treat any result as confirmed by the user.',
    languageInstruction(language),
  ].join(' ');
}

function extractModelOutput(value: unknown): unknown {
  if (!isRecord(value)) {
    throw new EdgeRequestError(502, 'PROVIDER_UNAVAILABLE', 'The recognition provider returned an invalid response.');
  }
  const result = value.result;
  const output = isRecord(result) ? result.response : null;
  if (typeof output === 'string') {
    if (output.length === 0 || output.length > MAX_MODEL_OUTPUT_CHARS) {
      throw new EdgeRequestError(502, 'PROVIDER_UNAVAILABLE', 'The recognition provider returned an invalid response.');
    }
    return output;
  }
  if (isRecord(output)) {
    if (JSON.stringify(output).length > MAX_MODEL_OUTPUT_CHARS) {
      throw new EdgeRequestError(502, 'PROVIDER_UNAVAILABLE', 'The recognition provider returned an invalid response.');
    }
    return output;
  }
  throw new EdgeRequestError(502, 'PROVIDER_UNAVAILABLE', 'The recognition provider returned an invalid response.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function identifyFoods(
  imageBase64: string,
  language: FoodLanguage,
  accountId: string,
  apiToken: string,
): Promise<{ items: RecognitionItem[]; usage: ProviderUsage | null }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 90_000);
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
            { role: 'system', content: buildPrompt(language) },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Identify the foods visible in this meal photo.' },
                {
                  type: 'image_url',
                  image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
                },
              ],
            },
          ],
          max_tokens: 2048,
          temperature: 0.1,
        }),
      },
    );

    if (!response.ok) {
      throw new EdgeRequestError(
        503,
        'PROVIDER_UNAVAILABLE',
        response.status === 429
          ? 'Cloudflare Workers AI is temporarily rate-limited. Please try again later.'
          : 'Food recognition is temporarily unavailable. Please try again later.',
      );
    }

    const responseBody: unknown = await response.json();
    const providerUsage = extractProviderUsage(responseBody);
    const rawOutput = extractModelOutput(responseBody);
    let decoded: unknown;
    if (typeof rawOutput === 'string') {
      try {
        // Models sometimes wrap JSON in ```json fences — strip before parse.
        decoded = JSON.parse(stripCodeFences(rawOutput));
      } catch {
        throw new EdgeRequestError(502, 'PROVIDER_UNAVAILABLE', 'The recognition provider returned malformed data.');
      }
    } else {
      decoded = rawOutput;
    }
    return { items: parseRecognitionModelOutput(decoded), usage: providerUsage };
  } catch (error) {
    if (error instanceof EdgeRequestError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new EdgeRequestError(504, 'PROVIDER_UNAVAILABLE', 'Food recognition timed out. Please try again.');
    }
    throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Food recognition is temporarily unavailable.');
  } finally {
    clearTimeout(timeoutId);
  }
}

async function matchCatalogueCandidates(
  supabase: ReturnType<typeof createClient>,
  items: RecognitionItem[],
  language: FoodLanguage,
) {
  return await Promise.all(items.map(async (item) => {
    const { data, error } = await supabase.rpc('search_food_catalog', {
      p_query: item.candidateName,
      p_language: language,
      p_limit: 5,
      p_offset: 0,
    });
    if (error) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Food catalogue matching is temporarily unavailable.');
    }
    return { ...item, catalogueMatches: data ?? [] };
  }));
}

type ServiceClient = ReturnType<typeof createClient>;

async function releaseRecognitionClaim(
  serviceClient: ServiceClient,
  requestId: string,
  userId: string,
): Promise<void> {
  try {
    await serviceClient.rpc('release_food_recognition', {
      p_request_id: requestId,
      p_user_id: userId,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'food_recognition.release_failed',
      requestId,
      userId,
      error: error instanceof Error ? error.message : 'unknown',
    }));
  }
}

async function persistRecognitionResult(
  serviceClient: ServiceClient,
  requestId: string,
  userId: string,
  result: unknown,
): Promise<boolean> {
  for (let attempt = 1; attempt <= COMPLETION_ATTEMPTS; attempt += 1) {
    try {
      const { data, error } = await serviceClient.rpc('complete_food_recognition', {
        p_request_id: requestId,
        p_user_id: userId,
        p_result: result,
      });
      if (!error && data === 'completed') return true;
      if (error) {
        console.error(JSON.stringify({
          event: 'food_recognition.persist_attempt_failed',
          requestId,
          userId,
          attempt,
          error: error.message,
        }));
      }
    } catch (error) {
      console.error(JSON.stringify({
        event: 'food_recognition.persist_attempt_failed',
        requestId,
        userId,
        attempt,
        error: error instanceof Error ? error.message : 'unknown',
      }));
    }
    if (attempt < COMPLETION_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 400));
    }
  }
  return false;
}

async function markNeedsReconciliation(
  serviceClient: ServiceClient,
  requestId: string,
  userId: string,
): Promise<void> {
  try {
    await serviceClient.rpc('mark_food_recognition_needs_reconciliation', {
      p_request_id: requestId,
      p_user_id: userId,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'food_recognition.reconciliation_mark_failed',
      requestId,
      userId,
      error: error instanceof Error ? error.message : 'unknown',
    }));
  }
}

function isV2ClaimError(error: { code?: string } | null): boolean {
  return error?.code === 'PGRST202';
}

function providerErrorCategory(error: unknown): 'provider_timeout' | 'provider_error' {
  return error instanceof EdgeRequestError && error.status === 504
    ? 'provider_timeout'
    : 'provider_error';
}

type RecognitionUsageEvent = {
  userId: string;
  requestId: string;
  status: string;
  latencyMs: number;
  errorCategory?: string | null;
  usage?: ProviderUsage | null;
};

// Best-effort telemetry write. A failure here must never fail the request or
// affect quota enforcement — it is logged and dropped.
async function recordRecognitionUsage(
  serviceClient: ServiceClient,
  event: RecognitionUsageEvent,
): Promise<void> {
  try {
    const { error } = await serviceClient.rpc('record_food_recognition_usage', {
      p_user_id: event.userId,
      p_request_id: event.requestId,
      p_model: MODEL,
      p_status: event.status,
      p_latency_ms: Math.max(0, Math.round(event.latencyMs)),
      p_error_category: event.errorCategory ?? null,
      p_provider_prompt_tokens: event.usage?.promptTokens ?? null,
      p_provider_completion_tokens: event.usage?.completionTokens ?? null,
      p_provider_neurons: event.usage?.neurons ?? null,
    });
    if (error) {
      console.error(JSON.stringify({
        event: 'food_recognition.usage_record_failed',
        requestId: event.requestId,
        userId: event.userId,
        status: event.status,
        error: error.message,
      }));
    }
  } catch (error) {
    console.error(JSON.stringify({
      event: 'food_recognition.usage_record_failed',
      requestId: event.requestId,
      userId: event.userId,
      status: event.status,
      error: error instanceof Error ? error.message : 'unknown',
    }));
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: { code: 'INVALID_REQUEST', message: 'Use POST for food recognition.' } }, 405);
  }

  try {
    const startedAt = Date.now();
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const cloudflareAccountId = Deno.env.get('CLOUDFLARE_ACCOUNT_ID');
    const cloudflareApiToken = Deno.env.get('CLOUDFLARE_API_TOKEN');
    if (!supabaseUrl || !supabaseAnonKey || !cloudflareAccountId || !cloudflareApiToken) {
      throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Food recognition is not configured.');
    }

    const authorization = request.headers.get('authorization');
    const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearerToken) {
      throw new EdgeRequestError(401, 'UNAUTHORIZED', 'Sign in before using food recognition.');
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    });
    const { data: userData, error: authError } = await supabase.auth.getUser(bearerToken);
    if (authError || !userData.user) {
      throw new EdgeRequestError(401, 'UNAUTHORIZED', 'Your session expired. Sign in again.');
    }
    const userId = userData.user.id;

    const input = parseRecognitionRequest(await readRequestBody(request));
    const serviceClient = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
      : null;
    if (!serviceClient) {
      console.warn(JSON.stringify({
        event: 'food_recognition.service_role_missing',
        requestId: input.requestId,
      }));
    }

    const trackUsage = serviceClient
      ? (status: string, errorCategory?: string | null, usage?: ProviderUsage | null) =>
        recordRecognitionUsage(serviceClient, {
          userId,
          requestId: input.requestId,
          status,
          latencyMs: Date.now() - startedAt,
          errorCategory,
          usage,
        })
      : async () => {};

    const fingerprint = await computeRecognitionFingerprint({
      imageBase64: input.imageBase64,
      language: input.language,
      model: MODEL,
    });

    let claim: { status: string; result?: unknown } | null = null;
    let useLegacyClaim = !serviceClient;
    if (serviceClient) {
      const { data: v2Data, error: v2Error } = await supabase.rpc('claim_food_recognition_v2', {
        p_request_id: input.requestId,
        p_payload_fingerprint: fingerprint,
      });
      if (v2Error && isV2ClaimError(v2Error)) {
        useLegacyClaim = true;
      } else if (v2Error) {
        await trackUsage('quota_unavailable', 'claim_rpc_error');
        throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Daily recognition limits could not be checked.');
      } else if (isRecord(v2Data)) {
        claim = {
          status: typeof v2Data.status === 'string' ? v2Data.status : 'unknown',
          result: v2Data.result,
        };
      }
    }

    if (useLegacyClaim) {
      const { data: claimStatus, error: claimError } = await supabase.rpc('claim_food_recognition', {
        p_request_id: input.requestId,
      });
      if (claimError) {
        await trackUsage('quota_unavailable', 'claim_rpc_error');
        throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Daily recognition limits could not be checked.');
      }
      if (claimStatus === 'limit') {
        await trackUsage('rate_limited', 'daily_limit');
        throw new EdgeRequestError(429, 'DAILY_LIMIT', 'You have used all food recognitions available today.');
      }
      if (claimStatus === 'attempt_limit') {
        await trackUsage('rate_limited', 'attempt_limit');
        throw new EdgeRequestError(429, 'ATTEMPT_LIMIT', 'You have reached today\'s photo attempt limit. Please try again tomorrow.');
      }
      if (claimStatus === 'duplicate') {
        await trackUsage('duplicate_processing', 'duplicate_request');
        throw new EdgeRequestError(409, 'DUPLICATE_REQUEST', 'This photo request was already submitted. Start a new attempt.');
      }
      if (claimStatus !== 'accepted') {
        await trackUsage('provider_error', 'unexpected_claim_status');
        throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Food recognition could not be started.');
      }
    } else if (claim) {
      if (claim.status === 'limit') {
        await trackUsage('rate_limited', 'daily_limit');
        throw new EdgeRequestError(429, 'DAILY_LIMIT', 'You have used all food recognitions available today.');
      }
      if (claim.status === 'attempt_limit') {
        await trackUsage('rate_limited', 'attempt_limit');
        throw new EdgeRequestError(429, 'ATTEMPT_LIMIT', 'You have reached today\'s photo attempt limit. Please try again tomorrow.');
      }
      if (claim.status === 'duplicate') {
        await trackUsage('duplicate_processing', 'duplicate_request');
        throw new EdgeRequestError(409, 'DUPLICATE_REQUEST', 'This photo request was already submitted. Start a new attempt.');
      }
      if (claim.status === 'conflict') {
        await trackUsage('conflict', 'payload_fingerprint_mismatch');
        throw new EdgeRequestError(409, 'REQUEST_CONFLICT', 'This request ID was already used with different photo data. Start a new attempt.');
      }
      if (claim.status === 'reconciliation') {
        await trackUsage('reconciliation', 'needs_reconciliation');
        throw new EdgeRequestError(409, 'RECONCILIATION_REQUIRED', 'This request is being reviewed. Please try again later or start a new attempt.');
      }
      if (claim.status === 'completed') {
        await trackUsage('replay', 'completed_replay');
        return jsonResponse(claim.result ?? { items: [] }, 200);
      }
      if (claim.status !== 'accepted') {
        await trackUsage('provider_error', 'unexpected_claim_status');
        throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE', 'Food recognition could not be started.');
      }
    }

    let providerUsage: ProviderUsage | null = null;
    let recognizedItems: RecognitionItem[];
    try {
      const identified = await identifyFoods(
        input.imageBase64,
        input.language,
        cloudflareAccountId,
        cloudflareApiToken,
      );
      recognizedItems = identified.items;
      providerUsage = identified.usage;
    } catch (error) {
      await trackUsage(
        providerErrorCategory(error),
        error instanceof EdgeRequestError ? error.code : 'unknown_error',
      );
      if (serviceClient) {
        await releaseRecognitionClaim(serviceClient, input.requestId, userId);
      }
      throw error;
    }
    // "No food found" is a legitimate model outcome, not an outage: it does
    // not consume a scan (the claim is released, refunding request_count)
    // but the attempt stays counted — every model call counts toward the
    // daily attempt cap and is never refunded.
    if (recognizedItems.length === 0) {
      await trackUsage('completed', 'no_food_found', providerUsage);
      if (serviceClient) {
        await releaseRecognitionClaim(serviceClient, input.requestId, userId);
      }
      return jsonResponse({ items: [] }, 200);
    }

    let items: Awaited<ReturnType<typeof matchCatalogueCandidates>>;
    try {
      items = await matchCatalogueCandidates(supabase, recognizedItems, input.language);
    } catch (error) {
      // Catalogue matching failed after inference but before anything was
      // persisted: safe to release the claim so the same requestId can be
      // retried immediately instead of waiting out the stale-claim window.
      await trackUsage('provider_error', 'catalogue_match');
      if (serviceClient) {
        await releaseRecognitionClaim(serviceClient, input.requestId, userId);
      }
      throw error;
    }
    const result = { items };

    if (serviceClient && !useLegacyClaim) {
      const persisted = await persistRecognitionResult(serviceClient, input.requestId, userId, result);
      if (!persisted) {
        console.error(JSON.stringify({
          event: 'food_recognition.persistence_failed',
          requestId: input.requestId,
          userId,
        }));
        await trackUsage('persist_failed', 'result_persist');
        await markNeedsReconciliation(serviceClient, input.requestId, userId);
      } else {
        await trackUsage('completed', null, providerUsage);
      }
    } else {
      await trackUsage('completed', null, providerUsage);
    }

    return jsonResponse(result, 200);
  } catch (error) {
    if (error instanceof EdgeRequestError) {
      return jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
    }
    if (error instanceof Error && error.name === 'RecognitionSchemaError') {
      return jsonResponse({
        error: {
          code: 'INVALID_REQUEST',
          message: 'The image or recognition response could not be validated.',
        },
      }, 400);
    }
    return jsonResponse({
      error: {
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Food recognition is temporarily unavailable. Please try again.',
      },
    }, 503);
  }
});
