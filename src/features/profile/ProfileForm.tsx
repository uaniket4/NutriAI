import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { AppText, Button, Card, FormField } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { saveProfile } from '@/features/profile/profile-service';
import type { ActivityLevel, DietaryPreference, Goal } from '@/features/profile/profile-types';
import { isProfileComplete, toProfileDraft, validateProfileForm, type ProfileFormErrors, type ProfileFormValues } from '@/features/profile/profile-validation';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';

const emptyValues: ProfileFormValues = {
  displayName: '',
  dateOfBirth: '',
  heightCm: '',
  currentWeightKg: '',
  goal: '',
  activityLevel: '',
  dietaryPreference: '',
  allergies: '',
  exclusions: '',
};

function fromProfile(profile: NonNullable<ReturnType<typeof useAuth>['profile']>): ProfileFormValues {
  return {
    displayName: profile.display_name,
    dateOfBirth: profile.date_of_birth ?? '',
    heightCm: profile.height_cm?.toString() ?? '',
    currentWeightKg: profile.current_weight_kg?.toString() ?? '',
    goal: profile.goal ?? '',
    activityLevel: profile.activity_level ?? '',
    dietaryPreference: profile.dietary_preference ?? '',
    allergies: profile.allergies.join(', '),
    exclusions: profile.exclusions.join(', '),
  };
}

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
}: {
  label: string;
  value: T | '';
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  error?: string;
}) {
  const colors = useTheme();
  return (
    <View style={styles.group}>
      <AppText size={13} weight="semibold">{label}</AppText>
      <View style={styles.choices}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.choice, { backgroundColor: selected ? colors.accentSoft : colors.surface, borderColor: selected ? colors.accent : colors.border }]}
            >
              <AppText size={12} weight={selected ? 'semibold' : 'medium'}>{option.label}</AppText>
            </Pressable>
          );
        })}
      </View>
      {error ? <AppText size={12} style={styles.errorText}>{error}</AppText> : null}
    </View>
  );
}

export function ProfileForm({ mode, onSaved }: { mode: 'setup' | 'edit'; onSaved?: () => void }) {
  const { session, profile, refreshProfile } = useAuth();
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const t = getMessages(language);
  const labels = t.profileForm;
  const [values, setValues] = useState<ProfileFormValues>(() => (profile ? fromProfile(profile) : emptyValues));
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const goalOptions = useMemo(() => [
    { value: 'lose_weight' as const, label: labels.loseWeight },
    { value: 'maintain_weight' as const, label: labels.maintainWeight },
    { value: 'gain_weight' as const, label: labels.gainWeight },
  ], [labels]);
  const activityOptions = useMemo(() => [
    { value: 'sedentary' as const, label: labels.sedentary },
    { value: 'light' as const, label: labels.light },
    { value: 'moderate' as const, label: labels.moderate },
    { value: 'very_active' as const, label: labels.veryActive },
  ], [labels]);
  const dietOptions = useMemo(() => [
    { value: 'vegetarian' as const, label: labels.vegetarian },
    { value: 'vegan' as const, label: labels.vegan },
    { value: 'eggetarian' as const, label: labels.eggetarian },
    { value: 'non_vegetarian' as const, label: labels.nonVegetarian },
    { value: 'jain' as const, label: labels.jain },
    { value: 'other' as const, label: labels.other },
  ], [labels]);

  function update<K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setSaved(false);
  }

  function fieldError(key: keyof ProfileFormValues) {
    const code = errors[key];
    return code ? labels.errors[code] : undefined;
  }

  async function submit() {
    setRequestError(null);
    setSaved(false);
    const nextErrors = validateProfileForm(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    if (!session?.user) {
      setRequestError(t.auth.sessionExpired);
      return;
    }

    setBusy(true);
    try {
      await saveProfile(session.user, toProfileDraft(values));
      await refreshProfile();
      setSaved(true);
      if (mode === 'setup' && isProfileComplete(profileFromValues(values))) {
        router.replace('/(tabs)/home');
      } else {
        onSaved?.();
      }
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : labels.errors.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <AppText size={13} muted>{labels.wellnessProfile}</AppText>
        <AppText size={28} weight="bold">{mode === 'setup' ? labels.setupTitle : labels.editTitle}</AppText>
        <AppText size={13} muted style={styles.description}>{mode === 'setup' ? labels.setupDescription : t.profileForm.setupDescription}</AppText>
      </View>
      {requestError ? <Card style={styles.errorCard}><AppText size={13} style={styles.errorText}>{requestError}</AppText></Card> : null}
      <View style={styles.form}>
        <FormField label={labels.displayName} value={values.displayName} onChangeText={(value) => update('displayName', value)} autoCapitalize="words" textContentType="name" error={fieldError('displayName')} />
        <FormField label={labels.dateOfBirth} value={values.dateOfBirth} onChangeText={(value) => update('dateOfBirth', value)} placeholder={labels.dateFormatHint} keyboardType="numbers-and-punctuation" error={fieldError('dateOfBirth')} />
        <View style={styles.row}>
          <FormField containerStyle={styles.halfField} label={labels.height} value={values.heightCm} onChangeText={(value) => update('heightCm', value)} keyboardType="decimal-pad" maxLength={6} error={fieldError('heightCm')} />
          <FormField containerStyle={styles.halfField} label={labels.weight} value={values.currentWeightKg} onChangeText={(value) => update('currentWeightKg', value)} keyboardType="decimal-pad" maxLength={6} error={fieldError('currentWeightKg')} />
        </View>
        <ChoiceGroup<Goal> label={labels.goal} value={values.goal} options={goalOptions} onChange={(value) => update('goal', value)} error={fieldError('goal')} />
        <ChoiceGroup<ActivityLevel> label={labels.activity} value={values.activityLevel} options={activityOptions} onChange={(value) => update('activityLevel', value)} error={fieldError('activityLevel')} />
        <ChoiceGroup<DietaryPreference> label={labels.diet} value={values.dietaryPreference} options={dietOptions} onChange={(value) => update('dietaryPreference', value)} error={fieldError('dietaryPreference')} />
        <FormField label={labels.allergies} value={values.allergies} onChangeText={(value) => update('allergies', value)} placeholder={labels.listHint} autoCapitalize="sentences" error={fieldError('allergies')} />
        <FormField label={labels.exclusions} value={values.exclusions} onChangeText={(value) => update('exclusions', value)} placeholder={labels.listHint} autoCapitalize="sentences" error={fieldError('exclusions')} />
      </View>
      <AppText size={12} muted style={styles.sexNote}>{labels.optionalSex}</AppText>
      {saved ? <AppText size={13} style={[styles.success, { color: colors.accent }]}>{labels.profileSaved}</AppText> : null}
      <Button title={busy ? labels.saving : mode === 'setup' ? labels.save : labels.saveChanges} disabled={busy} accessibilityState={{ busy, disabled: busy }} onPress={() => void submit()} style={styles.submit} />
    </Screen>
  );
}

function profileFromValues(values: ProfileFormValues) {
  return {
    display_name: values.displayName.trim(),
    height_cm: values.heightCm ? Number(values.heightCm) : null,
    current_weight_kg: values.currentWeightKg ? Number(values.currentWeightKg) : null,
    goal: values.goal || null,
    activity_level: values.activityLevel || null,
    dietary_preference: values.dietaryPreference || null,
  };
}

const styles = StyleSheet.create({
  header: { gap: 7, marginTop: 6, marginBottom: 21 },
  description: { lineHeight: 20 },
  form: { gap: 17 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  halfField: { flex: 1 },
  group: { gap: 9 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 40, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, justifyContent: 'center' },
  errorText: { color: '#B84D45' },
  errorCard: { borderColor: '#B84D45', marginBottom: 16 },
  sexNote: { lineHeight: 18, marginTop: 17 },
  success: { marginTop: 13, textAlign: 'center' },
  submit: { marginTop: 15, marginBottom: 25 },
});
