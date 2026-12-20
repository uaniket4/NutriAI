import { beforeEach, describe, expect, it, vi } from 'vitest';

import { formatLocalLogDate, getLocalLogDate, shiftLocalLogDate } from '@/features/meals/meal-date';
import {
  addMealItem,
  createIdempotencyKey,
  deleteMealItem,
  getDailyMeals,
  updateMealItem,
} from '@/features/meals/meal-service';

const { rpcMock, randomUUIDMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  randomUUIDMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({ rpc: rpcMock }),
}));

vi.mock('expo-crypto', () => ({
  randomUUID: randomUUIDMock,
}));

describe('local meal date', () => {
  it('uses local calendar components instead of UTC date conversion', () => {
    const date = new Date(2026, 11, 12, 23, 59);
    expect(getLocalLogDate(date)).toBe('2026-12-12');
  });

  it('switches diary dates across calendar boundaries without UTC conversion', () => {
    expect(shiftLocalLogDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftLocalLogDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftLocalLogDate('2024-02-29', 1)).toBe('2024-03-01');
    expect(shiftLocalLogDate('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('rejects invalid date strings and formats valid dates for selected locales', () => {
    expect(() => shiftLocalLogDate('2026-02-30', 1)).toThrow(RangeError);
    expect(() => formatLocalLogDate('not-a-date', 'en-IN')).toThrow(RangeError);
    expect(formatLocalLogDate('2026-12-12', 'en-IN')).toContain('2026');
  });
});

describe('typed meal service', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    randomUUIDMock.mockReset();
  });

  it('creates idempotency keys with Expo Crypto', () => {
    const idempotencyKey = '00000000-0000-4000-8000-000000000001';
    randomUUIDMock.mockReturnValue(idempotencyKey);

    expect(createIdempotencyKey()).toBe(idempotencyKey);
    expect(randomUUIDMock).toHaveBeenCalledOnce();
  });

  it('passes add payload and idempotency key to the RPC', async () => {
    const result = {
      meal_log_id: 'meal-id',
      meal_item: { id: 'item-id' },
    };
    rpcMock.mockResolvedValue({ data: result, error: null });

    await expect(addMealItem({
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      logDate: '2026-12-12',
      mealType: 'breakfast',
      foodId: 'food-id',
      servingId: 'serving-id',
      quantityGrams: 80,
      language: 'en',
    })).resolves.toEqual(result);

    expect(rpcMock).toHaveBeenCalledWith('add_meal_item', {
      p_idempotency_key: '00000000-0000-4000-8000-000000000001',
      p_log_date: '2026-12-12',
      p_meal_type: 'breakfast',
      p_food_id: 'food-id',
      p_serving_id: 'serving-id',
      p_quantity_grams: 80,
      p_language: 'en',
    });
  });

  it('retrieves, updates and deletes meals through the database RPC boundary', async () => {
    rpcMock.mockResolvedValueOnce({ data: [], error: null });
    await expect(getDailyMeals('2026-12-12')).resolves.toEqual([]);

    rpcMock.mockResolvedValueOnce({ data: { meal_log_id: 'meal-id' }, error: null });
    await expect(updateMealItem({
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      itemId: 'item-id',
      quantityGrams: 160,
    })).resolves.toEqual({ meal_log_id: 'meal-id' });

    rpcMock.mockResolvedValueOnce({
      data: { meal_log_id: 'meal-id', deleted_item_id: 'item-id', deleted: true },
      error: null,
    });
    await expect(deleteMealItem({
      idempotencyKey: '00000000-0000-4000-8000-000000000003',
      itemId: 'item-id',
    })).resolves.toMatchObject({ deleted: true });
  });

  it('surfaces database errors without fake success', async () => {
    const databaseError = new Error('Database unavailable');
    rpcMock.mockResolvedValue({ data: null, error: databaseError });

    await expect(getDailyMeals('2026-12-12')).rejects.toBe(databaseError);
  });
});
