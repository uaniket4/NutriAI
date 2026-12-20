import { create } from 'zustand';

import { getLocalLogDate } from '@/features/meals/meal-date';
import { getDailyMeals } from '@/features/meals/meal-service';
import type { MealLogRow } from '@/features/meals/meal-types';

type MealDiaryState = {
  selectedDate: string;
  meals: MealLogRow[];
  loading: boolean;
  error: string | null;
  loadedDate: string | null;
  loadedUserId: string | null;
  setSelectedDate: (date: string) => void;
  load: (userId: string, date: string, force?: boolean) => Promise<void>;
  clear: () => void;
};

let requestVersion = 0;
let inFlight: { key: string; promise: Promise<void> } | null = null;

export const useMealDiaryStore = create<MealDiaryState>((set, get) => ({
  selectedDate: getLocalLogDate(),
  meals: [],
  loading: true,
  error: null,
  loadedDate: null,
  loadedUserId: null,
  setSelectedDate: (selectedDate) => {
    if (get().selectedDate === selectedDate) return;
    requestVersion += 1;
    set({
      selectedDate,
      meals: [],
      loading: false,
      error: null,
      loadedDate: null,
      loadedUserId: null,
    });
  },
  load: async (userId, date, force = false) => {
    if (!userId) return;
    const key = `${userId}:${date}`;
    const state = get();

    if (!force && state.loadedDate === date && state.loadedUserId === userId && state.error === null) {
      return;
    }
    if (!force && inFlight?.key === key) {
      return inFlight.promise;
    }

    const version = ++requestVersion;
    const sameRequestedData = state.selectedDate === date && state.loadedUserId === userId;
    set({
      selectedDate: date,
      meals: sameRequestedData ? state.meals : [],
      loading: true,
      error: null,
      loadedDate: sameRequestedData ? state.loadedDate : null,
      loadedUserId: userId,
    });

    let promise!: Promise<void>;
    promise = (async () => {
      try {
        const meals = await getDailyMeals(date);
        if (version !== requestVersion) return;
        set({
          meals,
          loading: false,
          error: null,
          loadedDate: date,
          loadedUserId: userId,
        });
      } catch (error) {
        if (version !== requestVersion) return;
        set({
          meals: [],
          loading: false,
          error: error instanceof Error ? error.message : 'Daily meals could not be loaded.',
          loadedDate: null,
          loadedUserId: userId,
        });
      } finally {
        if (inFlight?.promise === promise) inFlight = null;
      }
    })();
    inFlight = { key, promise };
    return promise;
  },
  clear: () => {
    requestVersion += 1;
    inFlight = null;
    set({
      meals: [],
      loading: false,
      error: null,
      loadedDate: null,
      loadedUserId: null,
    });
  },
}));
