import type { User } from '@supabase/supabase-js';

import type { Language } from '@/i18n/language';
import { saveUserLanguage, saveUserTheme } from '@/features/profile/profile-service';
import { useAppStore } from '@/state/app-store';
import type { ThemeMode } from '@/theme/palette';

export async function persistLanguage(language: Language, user: User | null) {
  useAppStore.getState().setLanguage(language);
  useAppStore.getState().setPreferenceError(null);
  if (!user) return;
  try {
    await saveUserLanguage(user, language);
  } catch (error) {
    useAppStore.getState().setPreferenceError(
      error instanceof Error ? error.message : 'Your language could not be saved to your account.',
    );
    throw error;
  }
}

export async function persistTheme(theme: ThemeMode, user: User | null) {
  useAppStore.getState().setTheme(theme);
  useAppStore.getState().setPreferenceError(null);
  if (!user) return;
  try {
    await saveUserTheme(user, theme);
  } catch (error) {
    useAppStore.getState().setPreferenceError(
      error instanceof Error ? error.message : 'Your theme could not be saved to your account.',
    );
    throw error;
  }
}
