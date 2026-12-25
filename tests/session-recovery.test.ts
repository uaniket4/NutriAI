import { describe, expect, it } from 'vitest';

import { isTransientAuthError, resolveSessionStatus } from '../src/features/auth/session-recovery';

describe('isTransientAuthError', () => {
  it('treats network fetch failures as transient', () => {
    expect(isTransientAuthError(new TypeError('Network request failed'))).toBe(true);
    expect(isTransientAuthError(new Error('fetch failed'))).toBe(true);
    expect(isTransientAuthError('socket hang up')).toBe(true);
  });

  it('treats AuthRetryableFetchError and AuthUnknownError as transient', () => {
    expect(isTransientAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 })).toBe(true);
    expect(isTransientAuthError({ name: 'AuthUnknownError', message: 'boom' })).toBe(true);
  });

  it('treats server and rate-limit statuses as transient', () => {
    for (const status of [408, 425, 429, 500, 502, 503, 504]) {
      expect(isTransientAuthError({ name: 'AuthApiError', status, message: 'err' })).toBe(true);
    }
  });

  it('treats definitive credential rejections as non-transient', () => {
    for (const code of ['refresh_token_not_found', 'refresh_token_already_used', 'session_expired', 'session_not_found', 'invalid_grant', 'bad_jwt']) {
      expect(isTransientAuthError({ name: 'AuthApiError', code, status: 400, message: 'nope' })).toBe(false);
    }
  });

  it('treats other 4xx auth API errors as non-transient', () => {
    expect(isTransientAuthError({ name: 'AuthApiError', status: 401, message: 'invalid' })).toBe(false);
    expect(isTransientAuthError({ name: 'AuthApiError', status: 403, message: 'forbidden' })).toBe(false);
  });

  it('handles null and non-object errors safely', () => {
    expect(isTransientAuthError(null)).toBe(false);
    expect(isTransientAuthError(undefined)).toBe(false);
    expect(isTransientAuthError(42)).toBe(false);
  });
});

describe('resolveSessionStatus', () => {
  const fakeSession = { access_token: 'a', refresh_token: 'r', user: { id: 'u1' } };

  it('returns authenticated when a session is present', () => {
    expect(resolveSessionStatus({ session: fakeSession })).toEqual({ status: 'authenticated' });
    expect(resolveSessionStatus({ session: fakeSession, error: new Error('ignored') })).toEqual({ status: 'authenticated' });
  });

  it('returns unauthenticated when there is no session and no error', () => {
    expect(resolveSessionStatus({ session: null })).toEqual({ status: 'unauthenticated' });
    expect(resolveSessionStatus({ session: null, error: null })).toEqual({ status: 'unauthenticated' });
  });

  it('returns recovering when the session is missing but the error is transient', () => {
    const result = resolveSessionStatus({ session: null, error: new TypeError('Network request failed') });
    expect(result.status).toBe('recovering');
  });

  it('returns unauthenticated when the session is missing and the error is definitive', () => {
    const result = resolveSessionStatus({
      session: null,
      error: { name: 'AuthApiError', code: 'refresh_token_not_found', status: 400, message: 'Invalid Refresh Token' },
    });
    expect(result).toEqual({ status: 'unauthenticated' });
  });
});
