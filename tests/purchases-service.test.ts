import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, getSessionMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  getSessionMock: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

vi.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({
    functions: { invoke: invokeMock },
    auth: { getSession: getSessionMock },
  }),
}));

import { syncEntitlement } from '@/features/premium/purchases-service';

describe('syncEntitlement response mapping', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('reads the snake_case expires_at field returned by the edge function', async () => {
    invokeMock.mockResolvedValue({
      data: { premium: true, expires_at: '2027-01-01T00:00:00.000Z' },
      error: null,
    });

    await expect(syncEntitlement()).resolves.toEqual({
      premium: true,
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
  });

  it('normalizes the Postgres infinity timestamptz to null', async () => {
    invokeMock.mockResolvedValue({
      data: { premium: true, expires_at: 'infinity' },
      error: null,
    });

    await expect(syncEntitlement()).resolves.toEqual({
      premium: true,
      expiresAt: null,
    });
  });

  it('returns null expiresAt for non-string or missing expiry values', async () => {
    invokeMock.mockResolvedValue({
      data: { premium: false, expires_at: null },
      error: null,
    });

    await expect(syncEntitlement()).resolves.toEqual({
      premium: false,
      expiresAt: null,
    });
  });

  it('returns null when the function call fails', async () => {
    invokeMock.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(syncEntitlement()).resolves.toBeNull();

    invokeMock.mockRejectedValue(new Error('network'));
    await expect(syncEntitlement()).resolves.toBeNull();
  });
});
