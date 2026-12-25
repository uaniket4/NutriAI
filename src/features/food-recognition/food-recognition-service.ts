import { requireSupabase } from '@/lib/supabase';
import { RequestTimeoutError, withRequestTimeout } from '@/lib/request-timeout';
import { parseRecognitionApiResponse, type FoodLanguage, type RecognitionApiResponse } from '@/features/food-recognition/recognition-schema';
import { validateJpegBase64 } from '@/features/food-recognition/image-validation';

export type RecognitionErrorCode =
  | 'ATTEMPT_LIMIT'
  | 'DAILY_LIMIT'
  | 'DUPLICATE_REQUEST'
  | 'REQUEST_CONFLICT'
  | 'RECONCILIATION_REQUIRED'
  | 'INVALID_IMAGE'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'UNKNOWN';

export class FoodRecognitionError extends Error {
  constructor(
    message: string,
    readonly code: RecognitionErrorCode,
  ) {
    super(message);
    this.name = 'FoodRecognitionError';
  }
}

export async function recognizeFoods(input: {
  requestId: string;
  imageBase64: string;
  language: FoodLanguage;
  privacyConsent: boolean;
  adultConfirmed: boolean;
}): Promise<RecognitionApiResponse> {
  if (!input.privacyConsent || !input.adultConfirmed) {
    throw new FoodRecognitionError('Privacy consent and adult confirmation are required.', 'UNAUTHORIZED');
  }
  if (validateJpegBase64(input.imageBase64) !== null) {
    throw new FoodRecognitionError('Choose a valid, smaller meal photo.', 'INVALID_IMAGE');
  }

  // The edge function allows up to ~90s for provider inference plus catalogue
  // matching, so the client bound sits above that. The request is idempotent
  // via requestId + payload fingerprint: a retry after a timeout replays the
  // stored result or reports the in-flight duplicate instead of re-charging.
  const REQUEST_TIMEOUT_MS = 120_000;

  let response: { data: unknown; error: { context?: unknown } | null };
  try {
    response = await withRequestTimeout(
      requireSupabase().functions.invoke<unknown>('recognize-food', {
        body: {
          requestId: input.requestId,
          imageBase64: input.imageBase64,
          language: input.language,
          privacyConsent: input.privacyConsent,
          adultConfirmed: input.adultConfirmed,
        },
      }),
      REQUEST_TIMEOUT_MS,
      'Food recognition timed out. Check your connection and try again.',
    );
  } catch (invokeFailure) {
    if (invokeFailure instanceof RequestTimeoutError) {
      throw new FoodRecognitionError(invokeFailure.message, 'PROVIDER_UNAVAILABLE');
    }
    throw invokeFailure;
  }

  const { data, error } = response;
  if (error) {
    const context = error.context as { status?: unknown; clone?: unknown; json?: unknown } | null;
    const isResponseLike = typeof context === 'object' && context !== null
      && typeof context.status === 'number'
      && typeof context.clone === 'function';
    if (isResponseLike) {
      const response = context as Response;
      const responseBody: unknown = await response.clone().json().catch(() => null);
      if (isRecord(responseBody) && isRecord(responseBody.error) && typeof responseBody.error.code === 'string') {
        const code = parseErrorCode(responseBody.error.code);
        const message = typeof responseBody.error.message === 'string'
          ? responseBody.error.message
          : 'Food recognition could not be completed.';
        throw new FoodRecognitionError(message, code);
      }
      if (response.status === 401) {
        throw new FoodRecognitionError('Sign in before using food recognition.', 'UNAUTHORIZED');
      }
      throw new FoodRecognitionError('Food recognition could not be completed. Please try again.', 'PROVIDER_UNAVAILABLE');
    }
    throw new FoodRecognitionError('Network error while contacting food recognition. Check your connection and try again.', 'PROVIDER_UNAVAILABLE');
  }

  if (!data) {
    throw new FoodRecognitionError('The recognition service returned no result.', 'UNKNOWN');
  }
  return parseRecognitionApiResponse(data);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseErrorCode(value: string): RecognitionErrorCode {
  if (
    value === 'ATTEMPT_LIMIT'
    || value === 'DAILY_LIMIT'
    || value === 'DUPLICATE_REQUEST'
    || value === 'REQUEST_CONFLICT'
    || value === 'RECONCILIATION_REQUIRED'
    || value === 'INVALID_IMAGE'
    || value === 'PROVIDER_UNAVAILABLE'
    || value === 'UNAUTHORIZED'
  ) {
    return value;
  }
  return 'UNKNOWN';
}
