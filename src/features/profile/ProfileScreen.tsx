import { Link } from 'expo-router';
import { ChevronRight, Languages, Moon, ShieldCheck, UserRound } from 'lucide-react-native';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Avatar, Card, Divider } from '@/components/ui';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

export function ProfileScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const theme = useAppStore((state) => state.theme);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const language = useAppStore((state) => state.language);
  const languageName = language === 'en' ? 'English' : language === 'hi' ? 'हिन्दी' : 'मराठी';

  return (
    <Screen>
      <View style={styles.heading}>
        <AppText size={13} muted>YOUR SPACE</AppText>
        <AppText size={28} weight="bold">{t.profile}</AppText>
      </View>
      <Card style={styles.profileCard}>
        <Avatar size={64} />
        <View style={styles.profileInfo}><AppText size={19} weight="bold">Aanya Sharma</AppText><AppText size={13} muted>aanya.sharma@example.com</AppText></View>
        <View style={[styles.memberBadge, { backgroundColor: colors.accentSoft }]}><AppText size={10} weight="semibold">MEMBER</AppText></View>
      </Card>

      <AppText size={11} weight="bold" muted style={styles.label}>{t.settings}</AppText>
      <Card style={styles.settingsCard}>
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><Moon size={17} color={colors.accent} /></View>
          <AppText weight="medium" style={styles.settingTitle}>{t.darkMode}</AppText>
          <Switch accessibilityLabel={t.darkMode} value={theme === 'dark'} onValueChange={toggleTheme} trackColor={{ false: colors.border, true: colors.accent }} thumbColor={palette.white} />
        </View>
        <Divider />
        <Link href="/language" asChild>
          <Pressable accessibilityRole="button" style={styles.settingRow}>
            <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><Languages size={17} color={colors.accent} /></View>
            <View style={styles.settingText}><AppText weight="medium">{t.language}</AppText><AppText size={12} muted>{languageName}</AppText></View>
            <ChevronRight size={19} color={colors.muted} />
          </Pressable>
        </Link>
        <Divider />
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><UserRound size={17} color={colors.accent} /></View>
          <View style={styles.settingText}><AppText weight="medium">Personal details</AppText><AppText size={12} muted>{t.memberSince}</AppText></View>
        </View>
      </Card>

      <AppText size={11} weight="bold" muted style={styles.label}>{t.account}</AppText>
      <Card style={styles.privacy}>
        <View style={[styles.privacyIcon, { backgroundColor: colors.accentSoft }]}><ShieldCheck color={colors.accent} size={19} /></View>
        <View style={styles.settingText}><AppText weight="semibold">Your wellbeing, your data</AppText><AppText size={12} muted style={styles.privacyCopy}>This preview uses sample information only. No account or health data is sent anywhere.</AppText></View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 5, marginTop: 5, marginBottom: 20 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 17, marginBottom: 26 },
  profileInfo: { flex: 1, gap: 4 },
  memberBadge: { borderRadius: 9, paddingVertical: 6, paddingHorizontal: 8 },
  label: { letterSpacing: 1.1, marginBottom: 10, marginLeft: 3 },
  settingsCard: { paddingHorizontal: 14, paddingVertical: 2, marginBottom: 25 },
  settingRow: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingIcon: { width: 35, height: 35, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  settingTitle: { flex: 1 },
  settingText: { flex: 1, gap: 4 },
  privacy: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 16 },
  privacyIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  privacyCopy: { lineHeight: 18 },
});
