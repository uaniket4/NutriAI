/**
 * Session recovery helpers.
 *
 * A temporary network outage must never be treated as an intentional logout.
 * `@supabase/auth-js` returns `{ session: null, error }` from `getSession()`
 * when the stored access token is expired and the refresh attempt failed —
 * including transient network failures. The persisted refresh token may still
 * be perfectly valid, so the app must distinguish "no session" from
 * "session exists but cannot be refreshed right now".
 */

export type SessionRecoveryStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'recovering';

const TRANSIENT_ERROR_NAMES = new Set([
  'AuthRetryableFetchError',
  'AuthUnknownError',
]);

const DEFINITIVE_AUTH_ERROR_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_expired',
  'session_not_found',
  'invalid_grant',
  'bad_jwt',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Returns true when an auth error looks like a connectivity/transport problem
 * rather than a definitive rejection of the session. Conservative on purpose:
 * anything ambiguous is treated as transient so a flaky network can never
 * destroy a persisted session.
 */
export function isTransientAuthError(error: unknown): boolean {
  if (error == null) return false;
  if (error instanceof TypeError) return true;
  if (!isRecord(error)) {
    return /network|fetch|timeout|timed out|econn|enotfound|socket|offline/i.test(String(error));
  }

  const name = typeof error.name === 'string' ? error.name : '';
  const code = typeof error.code === 'string' ? error.code : '';
  const status = typeof error.status === 'number' ? error.status : undefined;
  const message = typeof error.message === 'string' ? error.message : '';

  if (DEFINITIVE_AUTH_ERROR_CODES.has(code) || DEFINITIVE_AUTH_ERROR_CODES.has(name)) {
    return false;
  }
  if (TRANSIENT_ERROR_NAMES.has(name)) return true;
  if (status !== undefined) {
    // 5xx, 408, 425, 429 are server-side/transient conditions, not credential
    // rejections.
    if (status >= 500 || status === 408 || status === 425 || status === 429) return true;
    if (status >= 400 && status < 500) return false;
  }
  return /network|fetch|timeout|timed out|econn|enotfound|socket|offline|aborted/i.test(message);
}

export type SessionResolution =
  | { status: 'authenticated' }
  | { status: 'unauthenticated' }
  | { status: 'recovering'; error: unknown };

/**
 * Maps a `getSession()`/`onAuthStateChange` outcome onto the app-level
 * session status.
 *
 * - session present            → authenticated
 * - session null, no error     → genuinely signed out
 * - session null + transient   → recovering (storage may still hold a valid
 *                                refresh token; retry instead of signing out)
 * - session null + definitive  → unauthenticated
 */
export function resolveSessionStatus(input: {
  session: unknown;
  error?: unknown;
}): SessionResolution {
  if (input.session) return { status: 'authenticated' };
  if (input.error == null) return { status: 'unauthenticated' };
  if (isTransientAuthError(input.error)) {
    return { status: 'recovering', error: input.error };
  }
  return { status: 'unauthenticated' };
}
