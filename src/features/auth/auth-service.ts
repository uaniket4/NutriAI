import { requireSupabase } from '@/lib/supabase';
import type { Language } from '@/i18n/language';
import type { ThemeMode } from '@/theme/palette';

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

export async function signInWithEmail(email: string, password: string) {
  const client = requireSupabase();
  const { error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
}

export async function signOut() {
  const client = requireSupabase();
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}
