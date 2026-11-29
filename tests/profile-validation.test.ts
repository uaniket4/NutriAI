import { describe, expect, it } from 'vitest';

import { validateLogin, validateRegistration } from '../src/features/auth/auth-validation';
import {
  isProfileComplete,
  splitTags,
  toProfileDraft,
  validateProfileForm,
  type ProfileFormValues,
} from '../src/features/profile/profile-validation';

const validProfile: ProfileFormValues = {
  displayName: ' Aanya Sharma ',
  dateOfBirth: '1995-03-12',
  heightCm: '165',
  currentWeightKg: '62.5',
  goal: 'maintain_weight',
  activityLevel: 'moderate',
  dietaryPreference: 'vegetarian',
  allergies: 'peanuts, sesame, peanuts',
  exclusions: 'mushrooms',
};

describe('authentication form validation', () => {
  it('accepts a valid registration and normalises only at the service boundary', () => {
    expect(validateRegistration('Aanya Sharma', 'aanya@example.com', 'secure123')).toEqual({});
  });

  it('rejects malformed email and short passwords', () => {
    expect(validateLogin('not-an-email', '')).toEqual({
      email: 'invalidEmail',
      password: 'passwordRequired',
    });
    expect(validateRegistration('Aanya', 'aanya@example.com', '1234567')).toEqual({
      password: 'passwordLength',
    });
  });
});

describe('profile validation and persistence model', () => {
  it('accepts valid ranges and optional date of birth', () => {
    expect(validateProfileForm(validProfile)).toEqual({});
    expect(validateProfileForm({ ...validProfile, dateOfBirth: '' })).toEqual({});
  });

  it('rejects impossible dates, out-of-range measures, and missing choices', () => {
    const errors = validateProfileForm({
      ...validProfile,
      dateOfBirth: '2025-02-29',
      heightCm: '261',
      currentWeightKg: '19.9',
      goal: '',
    });
    expect(errors).toMatchObject({
      dateOfBirth: 'invalidDate',
      heightCm: 'heightRange',
      currentWeightKg: 'weightRange',
      goal: 'goalRequired',
    });
  });

  it('normalises comma-separated food restrictions and strips duplicates', () => {
    expect(splitTags(' peanuts, sesame, peanuts ,, ')).toEqual(['peanuts', 'sesame']);
    expect(toProfileDraft(validProfile)).toMatchObject({
      display_name: 'Aanya Sharma',
      date_of_birth: '1995-03-12',
      height_cm: 165,
      current_weight_kg: 62.5,
      allergies: ['peanuts', 'sesame'],
      exclusions: ['mushrooms'],
    });
  });

  it('requires only profile fields needed to complete onboarding', () => {
    expect(isProfileComplete({
      display_name: 'Aanya',
      height_cm: 165,
      current_weight_kg: 62,
      goal: 'maintain_weight',
      activity_level: 'moderate',
      dietary_preference: 'vegetarian',
    })).toBe(true);
    expect(isProfileComplete(null)).toBe(false);
    expect(isProfileComplete({
      display_name: 'Aanya',
      height_cm: 165,
      current_weight_kg: null,
      goal: 'maintain_weight',
      activity_level: 'moderate',
      dietary_preference: 'vegetarian',
    })).toBe(false);
  });
});
