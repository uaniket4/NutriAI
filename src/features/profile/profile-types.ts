export type Goal = 'lose_weight' | 'maintain_weight' | 'gain_weight';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very_active';
export type DietaryPreference =
  | 'vegetarian'
  | 'vegan'
  | 'eggetarian'
  | 'non_vegetarian'
  | 'jain'
  | 'other';
export type Sex = 'female' | 'male' | 'intersex' | 'prefer_not_to_say';

export type ProfileDraft = {
  display_name: string;
  date_of_birth: string | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  goal: Goal | null;
  activity_level: ActivityLevel | null;
  dietary_preference: DietaryPreference | null;
  allergies: string[];
  exclusions: string[];
};
