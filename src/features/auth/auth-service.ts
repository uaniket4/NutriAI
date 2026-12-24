import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { requireSupabase } from '@/lib/supabase';
import type { Language } from '@/i18n/language';
import type { ThemeMode } from '@/theme/palette';
import { parseAuthCallback, validatePhoneNumber, validatePhoneOtp } from '@/features/auth/auth-validation';

export async function registerWithEmail(input: {
  displayName: string;
  email: string;
  password: string;
  language: Language;
  theme: ThemeMode;
}) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      emailRedirectTo: Linking.createURL('auth/callback'),
      data: {
        display_name: input.displayName.trim(),
        preferred_language: input.language,
        theme: input.theme,
      },
    },
  });
  if (error) throw error;
  return { emailConfirmationRequired: data.session === null };
}

export async function requestPasswordReset(email: string) {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo: Linking.createURL('auth/reset-password') },
  );
  if (error) throw error;
}

export async function updateAccountPassword(password: string) {
  const { error } = await requireSupabase().auth.updateUser({ password });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string) {
  const client = requireSupabase();
  const { error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
}

export async function signInWithOAuth(provider: 'google' | 'facebook') {
  const client = requireSupabase();
  const redirectTo = Linking.createURL('auth/callback');
  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data.url) throw new Error('The sign-in provider did not return a URL.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type === 'success') {
    await completeAuthCallback(result.url, redirectTo);
  } else if (result.type === 'locked') {
    throw new Error('Another sign-in browser session is already open. Close it and try again.');
  }
}

const callbacksInProgress = new Map<string, Promise<void>>();

export function completeAuthCallback(url: string, expectedRedirectTo: string) {
  const existing = callbacksInProgress.get(url);
  if (existing) return existing;

  const operation = (async () => {
    const client = requireSupabase();
    const callback = parseAuthCallback(url, expectedRedirectTo);
    const result = callback.type === 'code'
      ? await client.auth.exchangeCodeForSession(callback.code)
      : await client.auth.setSession({
          access_token: callback.accessToken,
          refresh_token: callback.refreshToken,
        });
    if (result.error) throw result.error;
  })();

  callbacksInProgress.set(url, operation);
  if (callbacksInProgress.size > 10) {
    const oldestUrl = callbacksInProgress.keys().next().value;
    if (oldestUrl) callbacksInProgress.delete(oldestUrl);
  }
  void operation.catch(() => callbacksInProgress.delete(url));
  return operation;
}

export async function sendPhoneOtp(phone: string) {
  const normalizedPhone = phone.trim();
  if (!validatePhoneNumber(normalizedPhone)) {
    throw new Error('PHONE_FORMAT_INVALID');
  }
  const { error } = await requireSupabase().auth.signInWithOtp({ phone: normalizedPhone });
  if (error) throw error;
}

export async function verifyPhoneOtp(phone: string, code: string) {
  const normalizedPhone = phone.trim();
  if (!validatePhoneNumber(normalizedPhone)) {
    throw new Error('PHONE_FORMAT_INVALID');
  }
  if (!validatePhoneOtp(code)) {
    throw new Error('PHONE_OTP_INVALID');
  }
  const { error } = await requireSupabase().auth.verifyOtp({
    phone: normalizedPhone,
    token: code.trim(),
    type: 'sms',
  });
  if (error) throw error;
}

export async function signOut() {
  const client = requireSupabase();
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}