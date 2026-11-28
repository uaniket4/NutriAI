import { create } from 'zustand';

import type { ThemeMode } from '@/theme/palette';

export type Language = 'en' | 'hi' | 'mr';

type AppState = {
  language: Language;
  theme: ThemeMode;
  setLanguage: (language: Language) => void;
  toggleTheme: () => void;
};

export const useAppStore = create<AppState>((set) => ({
  language: 'en',
  theme: 'light',
  setLanguage: (language) => set({ language }),
  toggleTheme: () =>
    set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' })),
}));
