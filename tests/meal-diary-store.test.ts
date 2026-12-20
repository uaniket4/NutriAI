import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useMealDiaryStore } from '@/features/meals/meal-diary-store';

const { getDailyMealsMock } = vi.hoisted(() => ({ getDailyMealsMock: vi.fn() }));

vi.mock('@/features/meals/meal-service', () => ({
  getDailyMeals: getDailyMealsMock,
}));

describe('shared meal diary state', () => {
  beforeEach(() => {
    getDailyMealsMock.mockReset();
    useMealDiaryStore.getState().clear();
  });

  it('deduplicates same-user and same-date loads', async () => {
    let resolve: (value: never[]) => void = () => undefined;
    getDailyMealsMock.mockImplementation(() => new Promise((done) => { resolve = done; }));

    const first = useMealDiaryStore.getState().load('user-a', '2026-12-12');
    const second = useMealDiaryStore.getState().load('user-a', '2026-12-12');
    expect(getDailyMealsMock).toHaveBeenCalledTimes(1);
    resolve([]);
    await Promise.all([first, second]);
    expect(useMealDiaryStore.getState()).toMatchObject({
      selectedDate: '2026-12-12',
      loadedDate: '2026-12-12',
      loadedUserId: 'user-a',
      loading: false,
      error: null,
    });
  });

  it('loads the selected date and replaces shared diary state', async () => {
    getDailyMealsMock.mockResolvedValue([]);

    await useMealDiaryStore.getState().load('user-a', '2026-12-12');
    useMealDiaryStore.getState().setSelectedDate('2026-12-13');
    await useMealDiaryStore.getState().load('user-a', '2026-12-13');

    expect(getDailyMealsMock.mock.calls.map(([date]) => date)).toEqual(['2026-12-12', '2026-12-13']);
    expect(useMealDiaryStore.getState().loadedDate).toBe('2026-12-13');
  });

  it('refreshes after a mutation and surfaces network errors without stale meals', async () => {
    const existing = [{ id: 'existing-meal' }];
    const updated = [{ id: 'updated-meal' }];
    getDailyMealsMock.mockResolvedValueOnce(existing);
    await useMealDiaryStore.getState().load('user-a', '2026-12-12');
    expect(useMealDiaryStore.getState().meals).toEqual(existing);

    getDailyMealsMock.mockResolvedValueOnce(updated);
    await useMealDiaryStore.getState().load('user-a', '2026-12-12', true);
    expect(useMealDiaryStore.getState().meals).toEqual(updated);

    const error = new Error('Network unavailable');
    getDailyMealsMock.mockRejectedValueOnce(error);
    await useMealDiaryStore.getState().load('user-a', '2026-12-12', true);

    expect(useMealDiaryStore.getState()).toMatchObject({
      meals: [],
      loading: false,
      error: 'Network unavailable',
    });
  });

  it('does not let a previous user response replace the current user diary', async () => {
    getDailyMealsMock.mockResolvedValue([]);
    let resolve: (value: never[]) => void = () => undefined;
    getDailyMealsMock.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));

    const first = useMealDiaryStore.getState().load('user-a', '2026-12-12');
    await useMealDiaryStore.getState().load('user-b', '2026-12-12');
    resolve([]);
    await first;

    expect(useMealDiaryStore.getState().loadedUserId).toBe('user-b');
  });
});
