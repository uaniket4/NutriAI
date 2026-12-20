import { requireSupabase } from '@/lib/supabase';
import type { FoodLanguage } from '@/lib/database.types';

export type CoachErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_REQUEST'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNKNOWN';

export class CoachError extends Error {
  constructor(
    message: string,
    readonly code: CoachErrorCode,
  ) {
    super(message);
    this.name = 'CoachError';
  }
}

export async function askCoach(input: {
  message: string;
  language: FoodLanguage;
}): Promise<string> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new CoachError('Ask the coach a question first.', 'INVALID_REQUEST');
  }

  const { data, error } = await requireSupabase().functions.invoke<unknown>('nutrition-coach', {
    body: { message: trimmed, language: input.language },
  });

  if (error) {
    const context = error.context as { status?: unknown; clone?: unknown; json?: unknown } | null;
    const isResponseLike = typeof context === 'object' && context !== null
      && typeof context.status === 'number'
      && typeof context.clone === 'function';
    if (isResponseLike) {
      const response = context as Response;
      const body: unknown = await response.clone().json().catch(() => null);
      if (isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string') {
        const code = parseCoachErrorCode(body.error.code);
        const message = typeof body.error.message === 'string'
          ? body.error.message
          : 'The coach could not answer right now.';
        throw new CoachError(message, code);
      }
      if (response.status === 401) {
        throw new CoachError('Sign in before using the coach.', 'UNAUTHORIZED');
      }
    }
    throw new CoachError('Could not reach the coach. Check your connection and try again.', 'PROVIDER_UNAVAILABLE');
  }

  if (!isRecord(data) || typeof data.reply !== 'string' || data.reply.trim().length === 0) {
    throw new CoachError('The coach returned no answer.', 'UNKNOWN');
  }
  return data.reply;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCoachErrorCode(value: string): CoachErrorCode {
  if (value === 'UNAUTHORIZED' || value === 'INVALID_REQUEST' || value === 'PROVIDER_UNAVAILABLE') {
    return value;
  }
  return 'UNKNOWN';
}
