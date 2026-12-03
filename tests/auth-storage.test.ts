import { describe, expect, it } from 'vitest';

import { createAuthStorage } from '../src/lib/auth-storage';

function createMemoryStore() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItemAsync: async (key: string) => entries.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { entries.set(key, value); },
    deleteItemAsync: async (key: string) => { entries.delete(key); },
  };
}

describe('secure auth session storage', () => {
  it('round-trips sessions larger than a single SecureStore item, including Unicode', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure);
    const session = JSON.stringify({ token: 'x'.repeat(2500), displayName: 'अनन्या 👋' });

    await storage.setItem('auth-token', session);

    expect(await storage.getItem('auth-token')).toBe(session);
    expect(secure.entries.size).toBeGreaterThan(2);
  });

  it('removes all session chunks on sign out', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure);
    await storage.setItem('auth-token', 'y'.repeat(1200));

    await storage.removeItem('auth-token');

    expect(await storage.getItem('auth-token')).toBeNull();
    expect(secure.entries.size).toBe(0);
  });

  it('reports an incomplete SecureStore session instead of returning a fake empty session', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure);
    secure.entries.set('auth-token.manifest', JSON.stringify({ count: 2 }));
    secure.entries.set('auth-token.chunk.0', 'part');

    await expect(storage.getItem('auth-token')).rejects.toThrow('incomplete');
  });

  it('rejects malformed manifests and still clears corrupted storage on logout', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure);
    secure.entries.set('auth-token.manifest', 'null');

    await expect(storage.getItem('auth-token')).rejects.toThrow('could not be read');
    await expect(storage.removeItem('auth-token')).resolves.toBeUndefined();
    expect(secure.entries.size).toBe(0);
  });

});
