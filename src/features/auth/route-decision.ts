import { isProfileComplete } from '@/features/profile/profile-validation';
import type { UserProfile } from '@/features/profile/profile-service';

export type EntryRoute = '/login' | '/onboarding' | '/(tabs)/home' | null;

export function decideEntryRoute(input: {
  loading: boolean;
  hasSession: boolean;
  profile: Pick<UserProfile, 'display_name' | 'height_cm' | 'current_weight_kg' | 'goal' | 'activity_level' | 'dietary_preference'> | null;
}): EntryRoute {
  if (input.loading) return null;
  if (!input.hasSession) return '/login';
  return isProfileComplete(input.profile) ? '/(tabs)/home' : '/onboarding';
}
