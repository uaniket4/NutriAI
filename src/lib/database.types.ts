import type { ActivityLevel, DietaryPreference, Goal, Sex } from '@/features/profile/profile-types';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ProfileRow = {
  user_id: string;
  display_name: string;
  date_of_birth: string | null;
  sex: Sex | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  goal: Goal | null;
  activity_level: ActivityLevel | null;
  dietary_preference: DietaryPreference | null;
  allergies: string[];
  exclusions: string[];
  created_at: string;
  updated_at: string;
};

export type UserPreferencesRow = {
  user_id: string;
  language: 'en' | 'hi' | 'mr';
  theme: 'light' | 'dark';
  created_at: string;
  updated_at: string;
};

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: '14.1' };
  public: {
    Tables: {
      profiles: Table<
        ProfileRow,
        Omit<ProfileRow, 'created_at' | 'updated_at'>,
        Partial<Omit<ProfileRow, 'user_id' | 'created_at' | 'updated_at'>>
      >;
      user_preferences: Table<
        UserPreferencesRow,
        Omit<UserPreferencesRow, 'created_at' | 'updated_at'>,
        Partial<Omit<UserPreferencesRow, 'user_id' | 'created_at' | 'updated_at'>>
      >;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
