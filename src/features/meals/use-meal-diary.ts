import { useCallback, useEffect } from 'react';

import { useAuth } from '@/features/auth/AuthProvider';
import { useMealDiaryStore } from '@/features/meals/meal-diary-store';

export function useMealDiary() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const selectedDate = useMealDiaryStore((state) => state.selectedDate);
  const meals = useMealDiaryStore((state) => state.meals);
  const loading = useMealDiaryStore((state) => state.loading);
  const error = useMealDiaryStore((state) => state.error);
  const setSelectedDate = useMealDiaryStore((state) => state.setSelectedDate);
  const load = useMealDiaryStore((state) => state.load);
  const clear = useMealDiaryStore((state) => state.clear);

  useEffect(() => {
    if (!userId) {
      clear();
      return;
    }
    void load(userId, selectedDate);
  }, [clear, load, selectedDate, userId]);

  const refresh = useCallback(async () => {
    if (!userId) {
      clear();
      return;
    }
    await load(userId, selectedDate, true);
  }, [clear, load, selectedDate, userId]);

  return {
    userId,
    selectedDate,
    meals,
    loading,
    error,
    setSelectedDate,
    refresh,
  };
}
