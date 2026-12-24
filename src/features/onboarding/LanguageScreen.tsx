import { router } from 'expo-router';
import { Check, Languages } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card } from '@/components/ui';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import type { Language } from '@/i18n/language';
import { persistLanguage } from '@/features/preferences/preferences-service';
import { useAuth } from '@/features/auth/AuthProvider';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { useState } from 'react';

const languageOptions: { id: Language; title: string; native: string; subtitle: string }[] = [
  { id: 'en', title: 'English', native: 'English', subtitle: 'A familiar start' },
  { id: 'hi', title: 'Hindi', native: 'हिन्दी', subtitle: 'अपनी भाषा में' },
  { id: 'mr', title: 'Marathi', native: 'मराठी', subtitle: 'तुमच्या भाषेत' },
];

export function LanguageScreen() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const preferenceError = useAppStore((state) => state.preferenceError);
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const t = getMessages(language);

  async function selectLanguage(nextLanguage: Language) {
    setRequestError(null);
    try {
      await persistLanguage(nextLanguage, session?.user ?? null);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : t.auth.errors.requestFailed);
    }
  }

  async function continueToAccount() {
    setBusy(true);
    if (session) router.replace('/');
    else router.replace('/login');
    setBusy(false);
  }

  return (
    <Screen scroll={false}>
      <View style={styles.page}>
        <View>
          <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}><Languages size={22} color={colors.accent} /></View>
          <AppText size={30} weight="bold" style={styles.title}>{t.languageTitle}</AppText>
          <AppText muted style={styles.description}>{t.languageDescription}</AppText>
          <View style={styles.options}>
            {languageOptions.map((option) => {
              const selected = language === option.id;
              return (
                <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => void selectLanguage(option.id)}>
                  <Card style={[styles.option, selected && { borderColor: palette.turmeric, borderWidth: 2, backgroundColor: colors.secondarySoft }]}>
                    <View style={styles.optionText}><AppText size={19} weight="semibold">{option.native}</AppText><AppText size={13} muted>{option.title} · {option.subtitle}</AppText></View>
                    <View style={[styles.radio, { borderColor: selected ? palette.turmeric : colors.border, backgroundColor: selected ? palette.turmeric : 'transparent' }]}>{selected ? <Check size={14} color={palette.white} /> : null}</View>
                  </Card>
                </Pressable>
              );
            })}
          </View>
          {requestError || preferenceError ? <Card style={styles.error}><AppText size={12}>{requestError ?? t.profileForm.preferenceSaveFailed}</AppText></Card> : null}
        </View>
        <Button title={t.continue} disabled={busy} onPress={() => void continueToAccount()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'space-between', paddingTop: 18, paddingBottom: 10 },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  title: { letterSpacing: -0.6, marginBottom: 8 },
  description: { lineHeight: 22 },
  options: { gap: 12, marginTop: 28 },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 17, paddingHorizontal: 16 },
  optionText: { flex: 1, gap: 5 },
  radio: { width: 23, height: 23, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  error: { borderColor: '#B84D45', marginTop: 16 },
});
