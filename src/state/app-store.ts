import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Language } from '@/i18n/language';
import type { ThemeMode } from '@/theme/palette';

type AppState = {
  language: Language;
  theme: ThemeMode;
  preferencesHydrated: boolean;
  preferenceError: string | null;
  setLanguage: (language: Language) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setPreferencesFromServer: (language: Language, theme: ThemeMode) => void;
  setPreferencesHydrated: (hydrated: boolean) => void;
  setPreferenceError: (message: string | null) => void;
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      language: 'en',
      theme: 'light',
      preferencesHydrated: false,
      preferenceError: null,
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' })),
      setPreferencesFromServer: (language, theme) => set({ language, theme }),
      setPreferencesHydrated: (preferencesHydrated) => set({ preferencesHydrated }),
      setPreferenceError: (preferenceError) => set({ preferenceError }),
    }),
    {
      name: 'nutriai-preferences-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ language: state.language, theme: state.theme }),
      skipHydration: true,
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          useAppStore.getState().setPreferenceError(
            error instanceof Error ? error.message : 'Saved preferences could not be loaded.',
          );
        }
        useAppStore.getState().setPreferencesHydrated(true);
      },
    },
  ),
);
