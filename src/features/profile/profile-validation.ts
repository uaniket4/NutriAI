import type { ProfileDraft } from '@/features/profile/profile-types';

export type ProfileFormValues = {
  displayName: string;
  dateOfBirth: string;
  heightCm: string;
  currentWeightKg: string;
  goal: NonNullable<ProfileDraft['goal']> | '';
  activityLevel: NonNullable<ProfileDraft['activity_level']> | '';
  dietaryPreference: NonNullable<ProfileDraft['dietary_preference']> | '';
  allergies: string;
  exclusions: string;
};

export type ProfileFormErrorCode = 'nameLength' | 'invalidDate' | 'heightRange' | 'weightRange' | 'goalRequired' | 'activityRequired' | 'dietRequired' | 'tagLimits';
export type ProfileFormErrors = Partial<Record<keyof ProfileFormValues, ProfileFormErrorCode>>;

const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value && date <= new Date();
};

export function splitTags(value: string) {
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];
}

export function validateProfileForm(values: ProfileFormValues): ProfileFormErrors {
  const errors: ProfileFormErrors = {};
  const displayName = values.displayName.trim();
  if (displayName.length < 2 || displayName.length > 80) errors.displayName = 'nameLength';

  if (values.dateOfBirth && !validDate(values.dateOfBirth)) {
    errors.dateOfBirth = 'invalidDate';
  }

  const height = Number(values.heightCm);
  if (!values.heightCm || !Number.isFinite(height) || height < 50 || height > 260) {
    errors.heightCm = 'heightRange';
  }

  const weight = Number(values.currentWeightKg);
  if (!values.currentWeightKg || !Number.isFinite(weight) || weight < 20 || weight > 400) {
    errors.currentWeightKg = 'weightRange';
  }

  if (!values.goal) errors.goal = 'goalRequired';
  if (!values.activityLevel) errors.activityLevel = 'activityRequired';
  if (!values.dietaryPreference) errors.dietaryPreference = 'dietRequired';

  for (const key of ['allergies', 'exclusions'] as const) {
    const tags = splitTags(values[key]);
    if (tags.length > 20 || tags.some((tag) => tag.length > 80)) {
      errors[key] = 'tagLimits';
    }
  }

  return errors;
}

export function toProfileDraft(values: ProfileFormValues): ProfileDraft {
  return {
    display_name: values.displayName.trim(),
    date_of_birth: values.dateOfBirth.trim() || null,
    height_cm: Number(values.heightCm),
    current_weight_kg: Number(values.currentWeightKg),
    goal: values.goal || null,
    activity_level: values.activityLevel || null,
    dietary_preference: values.dietaryPreference || null,
    allergies: splitTags(values.allergies),
    exclusions: splitTags(values.exclusions),
  };
}

export function isProfileComplete(
  profile: Pick<ProfileDraft, 'display_name' | 'height_cm' | 'current_weight_kg' | 'goal' | 'activity_level' | 'dietary_preference'> | null,
) {
  return Boolean(
    profile &&
      profile.display_name.trim().length >= 2 &&
      profile.height_cm !== null &&
      profile.current_weight_kg !== null &&
      profile.goal &&
      profile.activity_level &&
      profile.dietary_preference,
  );
}
