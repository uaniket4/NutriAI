import { describe, expect, it } from 'vitest';

import {
  parseAuthCallback,
  validatePasswordReset,
  validatePhoneNumber,
  validatePhoneOtp,
} from '../src/features/auth/auth-validation';

describe('phone authentication validation', () => {
  it('accepts international E.164 numbers and rejects local or malformed numbers', () => {
    expect(validatePhoneNumber('+919876543210')).toBe(true);
    expect(validatePhoneNumber('+14155552671')).toBe(true);
    expect(validatePhoneNumber('9876543210')).toBe(false);
    expect(validatePhoneNumber('+0123456789')).toBe(false);
    expect(validatePhoneNumber('+91 98765 43210')).toBe(false);
  });

  it('accepts only six-digit SMS codes', () => {
    expect(validatePhoneOtp('123456')).toBe(true);
    expect(validatePhoneOtp(' 123456 ')).toBe(true);
    expect(validatePhoneOtp('12345')).toBe(false);
    expect(validatePhoneOtp('12a456')).toBe(false);
  });
});

describe('authentication callback parsing', () => {
  const redirect = 'nutriai://auth/callback';

  it('reads access and refresh tokens from the URL fragment', () => {
    expect(parseAuthCallback(
      `${redirect}#access_token=access&refresh_token=refresh`,
      redirect,
    )).toEqual({ type: 'tokens', accessToken: 'access', refreshToken: 'refresh' });

    const resetRedirect = 'nutriai://auth/reset-password';
    expect(parseAuthCallback(
      `${resetRedirect}#access_token=access&refresh_token=refresh&type=recovery`,
      resetRedirect,
    )).toEqual({ type: 'tokens', accessToken: 'access', refreshToken: 'refresh' });
  });

  it('accepts PKCE authorization codes from the URL query', () => {
    expect(parseAuthCallback(`${redirect}?code=one-time-code`, redirect))
      .toEqual({ type: 'code', code: 'one-time-code' });
  });

  it('surfaces provider errors and rejects redirects outside the app callback', () => {
    expect(() => parseAuthCallback(`${redirect}#error_description=Access+denied`, redirect))
      .toThrow('Access denied');
    expect(() => parseAuthCallback('https://attacker.example/callback?code=secret', redirect))
      .toThrow('did not match the app callback');
    expect(() => parseAuthCallback(redirect, redirect))
      .toThrow('did not return a valid session');
  });

  it('validates matching new passwords and rejects mismatched or short passwords', () => {
    expect(validatePasswordReset('secure123', 'secure123')).toEqual({});
    expect(validatePasswordReset('short', 'different')).toEqual({
      password: 'passwordLength',
      confirmPassword: 'passwordMismatch',
    });
  });
});
