import AsyncStorage from '@react-native-async-storage/async-storage';

import type { UserProfile } from '@/features/profile/profile-service';

const CACHE_KEY = 'nutritone.profile-cache.v1';

type CachedProfile = {
  userId: string;
  profile: UserProfile | null;
};

/** Last successfully fetched profile, used to render the app shell instantly
 *  on cold start while the authoritative fetch refreshes in the background. */
export async function loadCachedProfile(): Promise<CachedProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedProfile;
    if (typeof parsed?.userId !== 'string' || !('profile' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCachedProfile(userId: string, profile: UserProfile | null): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ userId, profile } satisfies CachedProfile));
  } catch {
    // Cache is best-effort; a failed write must never break the app.
  }
}

export async function clearCachedProfile(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CACHE_KEY);
  } catch {
    // Ignore — clearing is best-effort.
  }
}
