import { Link, router } from 'expo-router';
import { ArrowRight, Bell, Crown, Flame, Leaf, Sparkles } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Avatar, Button, Card, Eyebrow, Pill, ProgressBar, SectionHeading } from '@/components/ui';
import { usePremium } from '@/features/premium/premium-store';
import { nutrition } from '@/mocks/dashboard';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { getMessages } from '@/i18n/translations';
import { useAuth } from '@/features/auth/AuthProvider';

export function HomeScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const { profile } = useAuth();
  const isDark = useAppStore((state) => state.theme === 'dark');
  const { isPremium } = usePremium();
  const remaining = nutrition.goal - nutrition.eaten;

  return (
    <Screen>
      <View style={styles.top}>
        <View style={styles.greeting}>
          <Eyebrow>{t.today}</Eyebrow>
          <AppText variant="title" weight="bold" style={styles.title}>{t.greeting.replace('{name}', profile?.display_name || t.fallbackName)}</AppText>
          <AppText muted>{t.homeIntro}</AppText>
        </View>
        <Link href="/profile" asChild>
          <Pressable accessibilityRole="button" accessibilityLabel="Open profile" style={styles.profileButton}>
            <Avatar />
            <View style={[styles.notification, { backgroundColor: colors.surface }]}><Bell size={16} color={colors.text} /></View>
          </Pressable>
        </Link>
      </View>

      <Card style={[styles.nutritionCard, { backgroundColor: palette.leaf, borderColor: palette.leaf }]} delay={40}>
        <View style={styles.heroHeading}>
          <AppText variant="heading" weight="bold" style={styles.heroText}>{t.nutrition}</AppText>
          <Pressable accessibilityRole="button" onPress={() => router.push('/(tabs)/food')} hitSlop={8}><AppText size={13} weight="bold" style={{ color: palette.turmeric }}>{t.seeDetails}</AppText></Pressable>
        </View>
        <View style={styles.calorieLine}>
          <View>
            <AppText size={12} style={styles.heroMuted}>{t.calories}</AppText>
            <View style={styles.calorieAmount}><AppText size={34} weight="bold" style={styles.heroText}>{nutrition.eaten.toLocaleString()}</AppText><AppText size={14} style={styles.heroMuted}> / {nutrition.goal.toLocaleString()}</AppText></View>
          </View>
          <View style={[styles.remainingBadge, { backgroundColor: palette.turmeric }]}>
            <AppText size={15} weight="bold" style={{ color: palette.leafDeep }}>{remaining}</AppText>
            <AppText size={10} weight="semibold" style={{ color: palette.leafDeep }}>{t.remaining}</AppText>
          </View>
        </View>
        <ProgressBar value={nutrition.eaten / nutrition.goal} color={palette.turmeric} height={11} />
        <View style={styles.macroRow}>
          {nutrition.macros.map((macro, index) => {
            const label = macro.key === 'protein' ? t.protein : macro.key === 'carbs' ? t.carbs : t.fat;
            return (
              <View key={macro.key} style={styles.macro}>
                <View style={styles.macroTop}><AppText size={12} style={styles.heroMuted}>{label}</AppText><AppText size={12} weight="semibold" style={styles.heroText}>{macro.amount}</AppText></View>
                <ProgressBar value={macro.progress} color={macro.color} />
              </View>
            );
          })}
        </View>
      </Card>

      {!isPremium ? (
        <Link href="/paywall" asChild>
          <Pressable accessibilityRole="button" accessibilityLabel={t.premium.goPremium}>
            <Card style={[styles.premiumCard, { backgroundColor: colors.secondarySoft, borderColor: palette.turmeric }]} delay={70}>
              <View style={styles.premiumIcon}><Crown size={19} color={palette.leafDeep} /></View>
              <View style={styles.premiumText}>
                <AppText weight="bold">{t.premium.upsellTitle}</AppText>
                <AppText size={12.5} muted style={styles.premiumBody}>{t.premium.upsellBody}</AppText>
              </View>
              <ArrowRight size={18} color={colors.spice} />
            </Card>
          </Pressable>
        </Link>
      ) : null}

      <SectionHeading title={t.nextMeal} />
      <Card style={styles.mealCard} delay={100}>
        <View style={[styles.mealIcon, { backgroundColor: colors.accentSoft }]}><AppText size={24}>🥗</AppText></View>
        <View style={styles.mealText}><AppText size={12} muted>{t.lunch}</AppText><AppText weight="semibold" style={styles.mealName}>{t.mealName}</AppText><AppText size={12} muted>~520 kcal · Protein-rich</AppText></View>
        <ArrowRight size={18} color={colors.muted} />
      </Card>

      <SectionHeading title={t.coachTitle} />
      <Card style={[styles.coachCard, { backgroundColor: colors.accent }]} delay={150}>
        <View style={styles.coachTop}><View style={styles.sparkle}><Sparkles size={17} color={palette.forest} /></View><Pill selected>JUST FOR YOU</Pill></View>
        <AppText size={17} weight="semibold" style={[styles.coachCopy, { color: isDark ? palette.forest : palette.white }]}>{t.coachText}</AppText>
        <Link href="/(tabs)/coach" asChild>
          <Button title={t.askCoach} icon={ArrowRight} compact variant="secondary" style={styles.coachButton} />
        </Link>
      </Card>

      <SectionHeading title={t.activityTitle} action="View" onAction={() => router.push('/(tabs)/activity')} />
      <Link href="/(tabs)/activity" asChild>
        <Pressable accessibilityRole="button">
          <Card style={styles.activityCard} delay={200}>
            <View style={[styles.activityIcon, { backgroundColor: colors.accentSoft }]}><Flame size={18} color={colors.accent} /></View>
            <View style={styles.activityText}><AppText weight="semibold">6,240 <AppText size={13} muted>{t.steps}</AppText></AppText><ProgressBar value={0.72} /></View>
            <AppText size={12} weight="semibold">72%</AppText>
          </Card>
        </Pressable>
      </Link>

      <SectionHeading title={t.habitsTitle} />
      <Card style={styles.habitsCard} delay={240}>
        {t.habits.map((habit, index) => (
          <View key={habit} style={[styles.habit, index > 0 && styles.habitBorder, index > 0 && { borderColor: colors.border }]}>
            <View style={[styles.habitCheck, { borderColor: index === 0 ? palette.forest : colors.border, backgroundColor: index === 0 ? palette.forest : 'transparent' }]}>{index === 0 ? <Leaf size={12} color={palette.white} /> : null}</View>
            <AppText size={14} style={index === 0 ? styles.doneText : undefined}>{habit}</AppText>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 23, paddingTop: 4 },
  greeting: { flex: 1, gap: 5 },
  title: { letterSpacing: -0.5 },
  profileButton: { paddingLeft: 10, paddingVertical: 5 },
  notification: { position: 'absolute', top: 0, right: -2, borderRadius: 12, padding: 5, borderWidth: 1, borderColor: palette.ivory },
  nutritionCard: { marginBottom: 18, padding: 21, borderRadius: 26 },
  heroText: { color: palette.cream },
  heroHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  heroMuted: { color: '#C9D8BE' },
  premiumCard: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 24, padding: 16 },
  premiumIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center' },
  premiumText: { flex: 1, gap: 3 },
  premiumBody: { lineHeight: 17 },
  calorieLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15 },
  calorieAmount: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  remainingBadge: { borderRadius: 15, paddingVertical: 9, paddingHorizontal: 13, alignItems: 'center' },
  macroRow: { flexDirection: 'row', gap: 14, marginTop: 20 },
  macro: { flex: 1, gap: 8 },
  macroTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 3 },
  mealCard: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 24 },
  mealIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  mealText: { flex: 1, gap: 4 },
  mealName: { fontSize: 15 },
  coachCard: { marginBottom: 24, padding: 20 },
  coachTop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 13 },
  sparkle: { width: 31, height: 31, borderRadius: 12, backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  coachCopy: { color: palette.white, lineHeight: 24, marginBottom: 15 },
  coachButton: { alignSelf: 'flex-start' },
  activityCard: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 23, paddingVertical: 15 },
  activityIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  activityText: { flex: 1, gap: 9 },
  habitsCard: { paddingHorizontal: 17, paddingVertical: 3 },
  habit: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  habitBorder: { borderTopWidth: StyleSheet.hairlineWidth },
  habitCheck: { width: 21, height: 21, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  doneText: { textDecorationLine: 'line-through', color: palette.muted },
});
