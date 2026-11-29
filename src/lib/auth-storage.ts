const CHUNK_SIZE = 450;

type KeyValueStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

type SecureStorage = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

export function createBrowserAuthStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof window === 'undefined' ? null : window.localStorage): KeyValueStorage {
  return {
    async getItem(key) {
      return storage?.getItem(key) ?? null;
    },
    async setItem(key, value) {
      storage?.setItem(key, value);
    },
    async removeItem(key) {
      storage?.removeItem(key);
    },
  };
}

function splitIntoChunks(value: string) {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length) {
    let end = Math.min(start + CHUNK_SIZE, value.length);
    if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1] ?? '') && /[\uDC00-\uDFFF]/.test(value[end] ?? '')) {
      end -= 1;
    }
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks;
}

export function createAuthStorage(
  secureStore: SecureStorage,
  webStorage: KeyValueStorage,
  platform: 'native' | 'web',
): KeyValueStorage {
  if (platform === 'web') return webStorage;

  return {
    async getItem(key) {
      const manifestValue = await secureStore.getItemAsync(`${key}.manifest`);
      if (!manifestValue) return null;

      let manifest: { count: number };
      try {
        const parsed = JSON.parse(manifestValue) as unknown;
        if (typeof parsed !== 'object' || parsed === null || !('count' in parsed)) {
          throw new Error('Invalid manifest shape');
        }
        manifest = parsed as { count: number };
      } catch {
        throw new Error('The saved sign-in session could not be read. Please sign in again.');
      }
      if (!Number.isInteger(manifest.count) || manifest.count < 1 || manifest.count > 20) {
        throw new Error('The saved sign-in session is invalid. Please sign in again.');
      }

      const chunks = await Promise.all(
        Array.from({ length: manifest.count }, (_, index) =>
          secureStore.getItemAsync(`${key}.chunk.${index}`),
        ),
      );
      if (chunks.some((chunk) => chunk === null)) {
        throw new Error('The saved sign-in session is incomplete. Please sign in again.');
      }
      return chunks.join('');
    },
    async setItem(key, value) {
      const chunks = splitIntoChunks(value);
      if (chunks.length > 20) {
        throw new Error('The sign-in session is too large to store securely on this device.');
      }

      const manifestKey = `${key}.manifest`;
      const previousValue = await secureStore.getItemAsync(manifestKey);
      let previousCount = 0;
      if (previousValue) {
        try {
          const previousManifest = JSON.parse(previousValue) as { count?: unknown };
          if (typeof previousManifest.count === 'number' && Number.isInteger(previousManifest.count) && previousManifest.count > 0 && previousManifest.count <= 20) {
            previousCount = previousManifest.count;
          }
        } catch {
          previousCount = 0;
        }
      }

      await Promise.all(
        chunks.map((chunk, index) => secureStore.setItemAsync(`${key}.chunk.${index}`, chunk)),
      );
      await secureStore.setItemAsync(manifestKey, JSON.stringify({ count: chunks.length }));

      for (let index = chunks.length; index < previousCount; index += 1) {
        await secureStore.deleteItemAsync(`${key}.chunk.${index}`);
      }
    },
    async removeItem(key) {
      const manifestKey = `${key}.manifest`;
      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          secureStore.deleteItemAsync(`${key}.chunk.${index}`),
        ),
      );
      await secureStore.deleteItemAsync(manifestKey);
    },
  };
}
