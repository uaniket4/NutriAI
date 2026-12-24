import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestTimeoutError, withRequestTimeout } from '@/lib/request-timeout';
import { addMealItem } from '@/features/meals/meal-service';
import { recognizeFoods, FoodRecognitionError } from '@/features/food-recognition/food-recognition-service';
import { sendMessage, CoachError } from '@/features/coach/coach-service';

const { rpcMock, invokeMock, randomUUIDMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  invokeMock: vi.fn(),
  randomUUIDMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({
    rpc: rpcMock,
    functions: { invoke: invokeMock },
  }),
}));

vi.mock('expo-crypto', () => ({
  randomUUID: randomUUIDMock,
}));

const validImage = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');

function neverResolves<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe('withRequestTimeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves with the underlying value before the deadline', async () => {
    const result = withRequestTimeout(Promise.resolve('ok'), 1000, 'too slow');
    await vi.advanceTimersByTimeAsync(10);
    await expect(result).resolves.toBe('ok');
  });

  it('propagates underlying rejections unchanged', async () => {
    const failure = new Error('network down');
    const result = withRequestTimeout(Promise.reject(failure), 1000, 'too slow');
    await expect(result).rejects.toBe(failure);
  });

  it('rejects with RequestTimeoutError after the deadline without cancelling the request', async () => {
    let settled = false;
    const pending = new Promise<string>(() => undefined).finally(() => { settled = true; });
    const result = withRequestTimeout(pending, 500, 'timed out');
    const assertion = expect(result).rejects.toBeInstanceOf(RequestTimeoutError);
    await vi.advanceTimersByTimeAsync(500);
    await assertion;
    // The wrapped promise is still pending — the timeout only stops waiting.
    expect(settled).toBe(false);
  });
});

describe('meal mutation timeouts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpcMock.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('times out a hung add_meal_item RPC instead of spinning forever', async () => {
    rpcMock.mockReturnValue(neverResolves());
    const promise = addMealItem({
      idempotencyKey: '00000000-0000-4000-8000-0000000000aa',
      logDate: '2026-12-20',
      mealType: 'lunch',
      foodId: 'food-id',
      servingId: null,
      quantityGrams: 100,
      language: 'en',
    });
    const assertion = expect(promise).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
    expect(rpcMock).toHaveBeenCalledWith('add_meal_item', expect.objectContaining({
      p_idempotency_key: '00000000-0000-4000-8000-0000000000aa',
    }));
  });
});

describe('food recognition timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invokeMock.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('surfaces a retryable PROVIDER_UNAVAILABLE error when the invoke hangs', async () => {
    invokeMock.mockReturnValue(neverResolves());
    const promise = recognizeFoods({
      requestId: '00000000-0000-4000-8000-0000000000bb',
      imageBase64: validImage,
      language: 'en',
      privacyConsent: true,
      adultConfirmed: true,
    });
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'FoodRecognitionError',
      code: 'PROVIDER_UNAVAILABLE',
    });
    await vi.advanceTimersByTimeAsync(120_000);
    await assertion;
  });
});

describe('coach send timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invokeMock.mockReset();
    randomUUIDMock.mockReturnValue('00000000-0000-4000-8000-0000000000cc');
  });
  afterEach(() => vi.useRealTimers());

  it('maps a hung coach invoke to a retryable CoachError', async () => {
    invokeMock.mockReturnValue(neverResolves());
    const promise = sendMessage({
      conversationId: '00000000-0000-4000-8000-0000000000dd',
      clientMessageId: '00000000-0000-4000-8000-0000000000ee',
      message: 'How much protein should I eat?',
      language: 'en',
    });
    const assertion = expect(promise).rejects.toBeInstanceOf(CoachError);
    await vi.advanceTimersByTimeAsync(90_000);
    await assertion;
    await expect(promise).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  });
});
