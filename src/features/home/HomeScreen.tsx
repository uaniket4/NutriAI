import { Link, router } from 'expo-router';
import { ArrowRight, Bell, Flame, Leaf, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Avatar, Button, Card, Pill, ProgressBar, ScalePressable, SectionHeading } from '@/components/ui';
import { DailyNutritionDashboard } from '@/features/nutrition/DailyNutritionDashboard';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { getMessages } from '@/i18n/translations';
import { useAuth } from '@/features/auth/AuthProvider';

export function HomeScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const { profile } = useAuth();
  const onAccent = palette.ink;

  return (
    <Screen>
      <View style={styles.top}>
        <View style={styles.greeting}>
          <AppText size={25} weight="bold" style={styles.title}>{t.greeting.replace('{name}', profile?.display_name || t.fallbackName)}</AppText>
          <AppText muted>{t.homeIntro}</AppText>
        </View>
        <Link href="/profile" asChild>
          <ScalePressable accessibilityRole="button" accessibilityLabel="Open profile" style={styles.profileButton}>
            <Avatar />
            <View style={[styles.notification, { backgroundColor: colors.surface, borderColor: colors.background }]}><Bell size={16} color={colors.text} /></View>
          </ScalePressable>
        </Link>
      </View>

      <View style={styles.nutritionCard}>
        <SectionHeading title={t.nutrition} action={t.seeDetails} onAction={() => router.push('/(tabs)/food')} />
        <DailyNutritionDashboard variant="compact" />
      </View>

      <SectionHeading title={t.coachTitle} />
      <Card style={[styles.coachCard, { backgroundColor: colors.accent }]} delay={150}>
        <View style={styles.coachTop}><View style={styles.sparkle}><Sparkles size={17} color={palette.forest} /></View><Pill selected>JUST FOR YOU</Pill></View>
        <AppText size={17} weight="semibold" style={[styles.coachCopy, { color: onAccent }]}>{t.coachText}</AppText>
        <Link href="/(tabs)/coach" asChild>
          <Button title={t.askCoach} icon={ArrowRight} compact variant="secondary" style={styles.coachButton} />
        </Link>
      </Card>

      <SectionHeading title={t.activityTitle} action="View" onAction={() => router.push('/(tabs)/activity')} />
      <Link href="/(tabs)/activity" asChild>
        <ScalePressable accessibilityRole="button">
          <Card style={styles.activityCard} delay={200}>
            <View style={[styles.activityIcon, { backgroundColor: colors.accentSoft }]}><Flame size={18} color={colors.accent} /></View>
            <View style={styles.activityText}>
              <AppText size={10} muted>{t.activityPreview}</AppText>
              <AppText weight="semibold">6,240 <AppText size={13} muted>{t.steps}</AppText></AppText>
              <ProgressBar value={0.72} />
            </View>
            <AppText size={12} weight="semibold">72%</AppText>
          </Card>
        </ScalePressable>
      </Link>

      <SectionHeading title={t.habitsTitle} />
      <Card style={styles.habitsCard} delay={240}>
        {t.habits.map((habit, index) => (
          <View key={habit} style={[styles.habit, index > 0 && styles.habitBorder, index > 0 && { borderColor: colors.border }]}>
            <View style={[styles.habitCheck, { borderColor: index === 0 ? colors.accent : colors.border, backgroundColor: index === 0 ? colors.accent : 'transparent' }]}>{index === 0 ? <Leaf size={12} color={onAccent} /> : null}</View>
            <AppText size={14} style={index === 0 ? [styles.doneText, { color: colors.muted }] : undefined}>{habit}</AppText>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, paddingTop: 4 },
  greeting: { flex: 1, gap: 4 },
  title: { letterSpacing: -0.5 },
  profileButton: { paddingLeft: 12, paddingVertical: 8 },
  notification: { position: 'absolute', top: 0, right: -2, borderRadius: 12, padding: 4, borderWidth: 1 },
  nutritionCard: { marginBottom: 24 },
  coachCard: { marginBottom: 24, padding: 20 },
  coachTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  sparkle: { width: 32, height: 32, borderRadius: 12, backgroundColor: palette.white, alignItems: 'center', justifyContent: 'center' },
  coachCopy: { lineHeight: 24, marginBottom: 16 },
  coachButton: { alignSelf: 'flex-start' },
  activityCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24, paddingVertical: 16 },
  activityIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  activityText: { flex: 1, gap: 8 },
  habitsCard: { paddingHorizontal: 16, paddingVertical: 4 },
  habit: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  habitBorder: { borderTopWidth: StyleSheet.hairlineWidth },
  habitCheck: { width: 20, height: 20, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  doneText: { textDecorationLine: 'line-through' },
});
