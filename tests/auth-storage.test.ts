import { describe, expect, it } from 'vitest';

import { createAuthStorage, createBrowserAuthStorage } from '../src/lib/auth-storage';

function createMemoryStore() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItemAsync: async (key: string) => entries.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { entries.set(key, value); },
    deleteItemAsync: async (key: string) => { entries.delete(key); },
  };
}

function createWebStore() {
  const entries = new Map<string, string>();
  return {
    getItem: async (key: string) => entries.get(key) ?? null,
    setItem: async (key: string, value: string) => { entries.set(key, value); },
    removeItem: async (key: string) => { entries.delete(key); },
  };
}

describe('secure auth session storage', () => {
  it('round-trips sessions larger than a single SecureStore item, including Unicode', async () => {
    const secure = createMemoryStore();
    const web = createWebStore();
    const storage = createAuthStorage(secure, web, 'native');
    const session = JSON.stringify({ token: 'x'.repeat(2500), displayName: 'अनन्या 👋' });

    await storage.setItem('auth-token', session);

    expect(await storage.getItem('auth-token')).toBe(session);
    expect(secure.entries.size).toBeGreaterThan(2);
  });

  it('removes all session chunks on sign out', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure, createWebStore(), 'native');
    await storage.setItem('auth-token', 'y'.repeat(1200));

    await storage.removeItem('auth-token');

    expect(await storage.getItem('auth-token')).toBeNull();
    expect(secure.entries.size).toBe(0);
  });

  it('uses the web storage adapter unchanged on web', async () => {
    const web = createWebStore();
    const storage = createAuthStorage(createMemoryStore(), web, 'web');
    await storage.setItem('auth-token', 'web-session');
    expect(await storage.getItem('auth-token')).toBe('web-session');
  });

  it('reports an incomplete SecureStore session instead of returning a fake empty session', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure, createWebStore(), 'native');
    secure.entries.set('auth-token.manifest', JSON.stringify({ count: 2 }));
    secure.entries.set('auth-token.chunk.0', 'part');

    await expect(storage.getItem('auth-token')).rejects.toThrow('incomplete');
  });

  it('rejects malformed manifests and still clears corrupted storage on logout', async () => {
    const secure = createMemoryStore();
    const storage = createAuthStorage(secure, createWebStore(), 'native');
    secure.entries.set('auth-token.manifest', 'null');

    await expect(storage.getItem('auth-token')).rejects.toThrow('could not be read');
    await expect(storage.removeItem('auth-token')).resolves.toBeUndefined();
    expect(secure.entries.size).toBe(0);
  });

  it('uses browser storage when available and is safe during server rendering', async () => {
    const values = new Map<string, string>();
    const browserStorage = createBrowserAuthStorage({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: (key) => { values.delete(key); },
    });
    await browserStorage.setItem('auth-token', 'saved-session');
    expect(await browserStorage.getItem('auth-token')).toBe('saved-session');
    await browserStorage.removeItem('auth-token');
    expect(await browserStorage.getItem('auth-token')).toBeNull();

    const serverStorage = createBrowserAuthStorage(null);
    expect(await serverStorage.getItem('auth-token')).toBeNull();
    await expect(serverStorage.setItem('auth-token', 'session')).resolves.toBeUndefined();
    await expect(serverStorage.removeItem('auth-token')).resolves.toBeUndefined();
  });
});
