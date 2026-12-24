import { Link, router } from 'expo-router';
import { ChevronRight, Crown, Download, Languages, LogOut, Moon, ShieldCheck, Sparkles, Trash2, UserRound } from 'lucide-react-native';
import { Alert, Pressable, Share, StyleSheet, Switch, View } from 'react-native';
import { useState } from 'react';

import { Screen } from '@/components/Screen';
import { AppText, Avatar, Card, Divider, Eyebrow, ScalePressable } from '@/components/ui';
import { usePremium } from '@/features/premium/premium-store';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { useAuth } from '@/features/auth/AuthProvider';
import { signOut } from '@/features/auth/auth-service';
import { persistTheme } from '@/features/preferences/preferences-service';
import { deleteOwnAccount, exportUserData } from '@/features/account/account-service';

export function ProfileScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const theme = useAppStore((state) => state.theme);
  const language = useAppStore((state) => state.language);
  const preferenceError = useAppStore((state) => state.preferenceError);
  const { session, profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const languageName = language === 'en' ? 'English' : language === 'hi' ? 'हिन्दी' : 'मराठी';
  const labels = t.profileForm;
  const { isPremium } = usePremium();

  async function changeTheme(value: boolean) {
    setRequestError(null);
    try {
      await persistTheme(value ? 'dark' : 'light', session?.user ?? null);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : labels.preferenceSaveFailed);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    setSignOutError(null);
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : t.auth.signOutFailed);
    } finally {
      setBusy(false);
    }
  }

  async function handleExportData() {
    setBusy(true);
    setRequestError(null);
    try {
      const data = await exportUserData();
      await Share.share({
        message: JSON.stringify(data, null, 2),
        title: 'nutritone-data-export.json',
      });
    } catch {
      setRequestError(labels.exportDataFailed);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteAccount() {
    setBusy(true);
    setSignOutError(null);
    try {
      await deleteOwnAccount();
      // The account no longer exists server-side; clear the local session.
      // signOut uses local scope and cannot fail on an already-deleted user.
      await signOut().catch(() => undefined);
      router.replace('/login');
    } catch {
      setSignOutError(labels.deleteAccountFailed);
      setBusy(false);
    }
  }

  function handleDeleteAccount() {
    Alert.alert(labels.deleteAccountConfirmTitle, labels.deleteAccountConfirmBody, [
      { text: labels.deleteAccountCancel, style: 'cancel' },
      { text: labels.deleteAccountConfirm, style: 'destructive', onPress: () => void confirmDeleteAccount() },
    ]);
  }

  return (
    <Screen>
      <View style={styles.heading}>
        <Eyebrow>{labels.yourSpace}</Eyebrow>
        <AppText variant="title" weight="bold">{t.profile}</AppText>
      </View>
      <Card style={styles.profileCard}>
        <Avatar size={64} />
        <View style={styles.profileInfo}><AppText size={19} weight="bold">{profile?.display_name || session?.user.email || 'Nutritone'}</AppText><AppText size={13} muted>{session?.user.email ?? labels.notProvided}</AppText></View>
        <View style={[styles.memberBadge, { backgroundColor: colors.accentSoft }]}><AppText size={10} weight="semibold">{labels.memberBadge}</AppText></View>
      </Card>

      <Link href="/paywall" asChild>
        <Pressable accessibilityRole="button" accessibilityLabel={t.premium.goPremium}>
          <Card style={[styles.premiumCard, { backgroundColor: isPremium ? colors.accentSoft : palette.leaf, borderColor: isPremium ? colors.border : palette.leaf }]}>
            <View style={styles.premiumIcon}><Crown size={19} color={palette.leafDeep} /></View>
            <View style={styles.settingText}>
              <AppText weight="bold" style={isPremium ? undefined : { color: palette.cream }}>{isPremium ? t.premium.premiumActive : t.premium.goPremium}</AppText>
              <AppText size={12.5} muted={!isPremium} style={isPremium ? undefined : { color: '#C9D8BE' }}>{isPremium ? t.premium.premiumActiveSubtitle : t.premium.goPremiumSubtitle}</AppText>
            </View>
            <ChevronRight size={19} color={isPremium ? colors.muted : palette.turmeric} />
          </Card>
        </Pressable>
      </Link>

      <AppText size={11} weight="bold" muted style={styles.label}>{t.settings}</AppText>
      <Card style={styles.settingsCard}>
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><Moon size={17} color={colors.accent} /></View>
          <AppText weight="medium" style={styles.settingTitle}>{t.darkMode}</AppText>
          <Switch accessibilityLabel={t.darkMode} value={theme === 'dark'} onValueChange={(value) => void changeTheme(value)} trackColor={{ false: colors.border, true: colors.accent }} thumbColor={palette.white} />
        </View>
        <Divider />
        <Link href="/language" asChild>
          <ScalePressable accessibilityRole="button" style={styles.settingRow}>
            <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><Languages size={17} color={colors.accent} /></View>
            <View style={styles.settingText}><AppText weight="medium">{t.language}</AppText><AppText size={12} muted>{languageName}</AppText></View>
            <ChevronRight size={19} color={colors.muted} />
          </ScalePressable>
        </Link>
        <Divider />
        <Link href="/paywall" asChild>
          <ScalePressable accessibilityRole="button" style={styles.settingRow}>
            <View style={[styles.settingIcon, { backgroundColor: colors.accent }]}><Sparkles size={17} color={palette.ink} /></View>
            <View style={styles.settingText}><AppText weight="medium">{t.paywall.goPro}</AppText><AppText size={12} muted>{t.paywall.badge}</AppText></View>
            <ChevronRight size={19} color={colors.muted} />
          </ScalePressable>
        </Link>
        <Divider />
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}><UserRound size={17} color={colors.accent} /></View>
          <View style={styles.settingText}><AppText weight="medium">{labels.accountEmail}</AppText><AppText size={12} muted>{session?.user.email}</AppText></View>
        </View>
      </Card>

      {requestError || preferenceError ? <Card style={styles.error}><AppText size={12}>{requestError ?? labels.preferenceSaveFailed}</AppText></Card> : null}
      <AppText size={11} weight="bold" muted style={styles.label}>{labels.currentProfile}</AppText>
      <Card style={styles.details}>
        <Detail label={labels.height} value={profile?.height_cm ? `${profile.height_cm} cm` : '—'} />
        <Detail label={labels.weight} value={profile?.current_weight_kg ? `${profile.current_weight_kg} kg` : '—'} />
        <Detail label={labels.goal} value={profile?.goal ? labels[profile.goal === 'lose_weight' ? 'loseWeight' : profile.goal === 'gain_weight' ? 'gainWeight' : 'maintainWeight'] : '—'} />
        <Detail label={labels.diet} value={profile?.dietary_preference ? labels[profile.dietary_preference === 'non_vegetarian' ? 'nonVegetarian' : profile.dietary_preference] : '—'} />
        <Detail label={labels.activity} value={profile?.activity_level ? labels[profile.activity_level === 'very_active' ? 'veryActive' : profile.activity_level] : '—'} />
        <Detail label={labels.dateOfBirth} value={profile?.date_of_birth ?? labels.notProvided} />
        <Detail label={labels.allergies} value={profile?.allergies.length ? profile.allergies.join(', ') : labels.notProvided} />
        <Detail label={labels.exclusions} value={profile?.exclusions.length ? profile.exclusions.join(', ') : labels.notProvided} />
        <Link href="/profile-edit" asChild><ScalePressable accessibilityRole="button" style={styles.editLink}><AppText size={13} weight="semibold" style={{ color: colors.accentText }}>{labels.editProfile}</AppText><ChevronRight size={17} color={colors.accent} /></ScalePressable></Link>
      </Card>

      <AppText size={11} weight="bold" muted style={styles.label}>{t.account}</AppText>
      <Card style={styles.privacy}>
        <View style={[styles.privacyIcon, { backgroundColor: colors.accentSoft }]}><ShieldCheck color={colors.accent} size={19} /></View>
        <View style={styles.settingText}><AppText weight="semibold">{labels.privacyTitle}</AppText><AppText size={12} muted style={styles.privacyCopy}>{labels.privacyDescription}</AppText></View>
      </Card>
      {signOutError ? <Card style={styles.error}><AppText size={12}>{signOutError}</AppText></Card> : null}
      <ScalePressable accessibilityRole="button" accessibilityState={{ busy }} onPress={() => void handleExportData()} disabled={busy} style={styles.signOut}>
        <Download size={17} color={colors.muted} /><AppText size={14} weight="semibold" muted>{labels.exportData}</AppText>
      </ScalePressable>
      <ScalePressable accessibilityRole="button" accessibilityState={{ busy }} onPress={handleDeleteAccount} disabled={busy} style={styles.signOut}>
        <Trash2 size={17} color="#B84D45" /><AppText size={14} weight="semibold" style={{ color: '#B84D45' }}>{busy ? labels.deleteAccountWorking : labels.deleteAccount}</AppText>
      </ScalePressable>
      <ScalePressable accessibilityRole="button" accessibilityState={{ busy }} onPress={() => void handleSignOut()} disabled={busy} style={styles.signOut}>
        <LogOut size={17} color={colors.muted} /><AppText size={14} weight="semibold" muted>{busy ? t.auth.signingOut : t.auth.signOut}</AppText>
      </ScalePressable>
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <View style={styles.detailRow}><AppText size={13} muted>{label}</AppText><AppText size={13} weight="semibold">{value}</AppText></View>;
}

const styles = StyleSheet.create({
  heading: { gap: 5, marginTop: 5, marginBottom: 20 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 17, marginBottom: 16 },
  premiumCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16, marginBottom: 26 },
  premiumIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center' },
  profileInfo: { flex: 1, gap: 4 },
  memberBadge: { borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10 },
  label: { letterSpacing: 1.1, marginBottom: 12, marginLeft: 4 },
  settingsCard: { paddingHorizontal: 16, paddingVertical: 4, marginBottom: 24 },
  settingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  settingTitle: { flex: 1 },
  settingText: { flex: 1, gap: 4 },
  privacy: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 16 },
  privacyIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  privacyCopy: { lineHeight: 20 },
  details: { paddingHorizontal: 16, paddingVertical: 8, marginBottom: 24 },
  detailRow: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  editLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.line, marginTop: 4 },
  error: { borderColor: '#B84D45', marginBottom: 16 },
  signOut: { minHeight: 56, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 24 },
});
