import type { User } from '@supabase/supabase-js';

import type { Language } from '@/i18n/language';
import type { ProfileRow, UserPreferencesRow } from '@/lib/database.types';
import { requireSupabase } from '@/lib/supabase';
import type { ProfileDraft } from '@/features/profile/profile-types';

export type UserProfile = ProfileRow & { preferred_language: Language };
export type UserPreferences = Pick<UserPreferencesRow, 'language' | 'theme'>;

export async function fetchProfile(user: User): Promise<{ profile: UserProfile | null; preferences: UserPreferences }> {
  const client = requireSupabase();
  const [profileResult, preferencesResult] = await Promise.all([
    client.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    client.from('user_preferences').select('language,theme').eq('user_id', user.id).maybeSingle(),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (preferencesResult.error) throw preferencesResult.error;
  if (!preferencesResult.data) {
    throw new Error('Your saved preferences are unavailable. Please try again.');
  }

  return {
    profile: profileResult.data
      ? { ...profileResult.data, preferred_language: preferencesResult.data.language }
      : null,
    preferences: preferencesResult.data,
  };
}

export async function saveProfile(user: User, draft: ProfileDraft): Promise<ProfileRow> {
  const client = requireSupabase();
  const { data: existing, error: existingError } = await client
    .from('profiles')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (existingError) throw existingError;

  const result = existing
    ? await client.from('profiles').update(draft).eq('user_id', user.id).select('*').single()
    : await client.from('profiles').insert({ ...draft, sex: null, user_id: user.id }).select('*').single();

  if (result.error) throw result.error;
  return result.data;
}

export async function saveUserLanguage(user: User, value: UserPreferences['language']) {
  const client = requireSupabase();
  const { data, error } = await client
    .from('user_preferences')
    .update({ language: value })
    .eq('user_id', user.id)
    .select('user_id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Your saved preferences are unavailable. Please try again.');
}

export async function saveUserTheme(user: User, value: UserPreferences['theme']) {
  const client = requireSupabase();
  const { data, error } = await client
    .from('user_preferences')
    .update({ theme: value })
    .eq('user_id', user.id)
    .select('user_id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Your saved preferences are unavailable. Please try again.');
}
