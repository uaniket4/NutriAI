import { describe, expect, it } from 'vitest';

import { decideEntryRoute } from '../src/features/auth/route-decision';
import type { UserProfile } from '../src/features/profile/profile-service';

const profile = {
  display_name: 'Aanya',
  height_cm: 165,
  current_weight_kg: 62,
  goal: 'maintain_weight',
  activity_level: 'moderate',
  dietary_preference: 'vegetarian',
} as UserProfile;

describe('startup route decisions', () => {
  it('waits for secure session and profile restoration', () => {
    expect(decideEntryRoute({ loading: true, hasSession: false, profile: null })).toBeNull();
  });

  it('routes guests to login', () => {
    expect(decideEntryRoute({ loading: false, hasSession: false, profile: null })).toBe('/login');
  });

  it('routes signed-in users with incomplete profiles to onboarding', () => {
    expect(decideEntryRoute({ loading: false, hasSession: true, profile: null })).toBe('/onboarding');
  });

  it('routes signed-in users with completed profiles to Home', () => {
    expect(decideEntryRoute({ loading: false, hasSession: true, profile })).toBe('/(tabs)/home');
  });
});
