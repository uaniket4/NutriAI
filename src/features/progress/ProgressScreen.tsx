import { ArrowDownRight, ArrowUpRight, Check, Flame, Utensils } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Card, Eyebrow, ProgressBar, SectionHeading } from '@/components/ui';
import { activityDays } from '@/mocks/dashboard';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

export function ProgressScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));

  return (
    <Screen>
      <View style={styles.heading}><Eyebrow>{t.today}</Eyebrow><AppText variant="title" weight="bold">{t.progressScreenTitle}</AppText><AppText muted>{t.progressSubtitle}</AppText></View>
      <Card style={[styles.streakCard, { backgroundColor: colors.secondarySoft, borderColor: palette.turmeric }]}>
        <View style={[styles.flame, { backgroundColor: palette.turmeric }]}><Flame color={palette.leafDeep} size={21} /></View>
        <View style={styles.streakText}><AppText size={12} muted>YOUR CURRENT STREAK</AppText><AppText size={25} weight="bold">6 days</AppText></View>
        <View style={styles.streakBadge}><AppText size={11} weight="semibold">Lovely work</AppText></View>
      </Card>

      <SectionHeading title={t.weeklyProgress} />
      <Card style={styles.weekCard}>
        <View style={styles.weekChart}>
          {activityDays.map((day, index) => (
            <View key={`${day.label}-${index}`} style={styles.day}>
              <View style={[styles.dayCheck, { backgroundColor: day.value > 0.4 ? colors.accent : colors.track }]}>{day.value > 0.4 ? <Check size={13} color={palette.white} /> : null}</View>
              <AppText size={11} muted>{day.label}</AppText>
            </View>
          ))}
        </View>
        <ProgressBar value={5 / 7} color={colors.secondary} />
        <AppText size={12} muted style={styles.weekCaption}>5 of 7 daily goals completed</AppText>
      </Card>

      <View style={styles.metrics}>
        <Card style={styles.metricCard}><View style={styles.metricHeader}><Utensils size={17} color={colors.accent} /><AppText size={11} muted>{t.mealsLogged}</AppText></View><AppText size={25} weight="bold">18</AppText><AppText size={11} muted>this week</AppText></Card>
        <Card style={styles.metricCard}><View style={styles.metricHeader}><Flame size={17} color={colors.secondary} /><AppText size={11} muted>{t.habitStreak}</AppText></View><AppText size={25} weight="bold">6</AppText><AppText size={11} muted>current best</AppText></Card>
      </View>

      <SectionHeading title={t.weightTrend} />
      <Card style={styles.weightCard}>
        <View style={styles.weightTop}><View><AppText size={12} muted>Last check-in</AppText><AppText size={31} weight="bold">64.2 <AppText size={15} muted>kg</AppText></AppText></View><View style={[styles.change, { backgroundColor: colors.accentSoft }]}><ArrowDownRight color={colors.accent} size={15} /><AppText size={12} weight="semibold">0.3 kg</AppText></View></View>
        <View style={styles.chartLine}><View style={[styles.lineSegment, { backgroundColor: colors.border }]} /><ArrowUpRight size={14} color={colors.secondary} /><View style={[styles.lineSegment, { backgroundColor: colors.border }]} /><ArrowDownRight size={14} color={colors.accent} /><View style={[styles.lineSegment, { backgroundColor: colors.border }]} /></View>
        <AppText size={12} muted>{t.weightNote}</AppText>
      </Card>
      <AppText size={11} muted style={styles.disclaimer}>Progress data is sample content. No health records are stored.</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 5, marginTop: 5, marginBottom: 22 },
  streakCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 25, padding: 16 },
  flame: { width: 47, height: 47, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  streakText: { flex: 1, gap: 3 },
  streakBadge: { backgroundColor: palette.paleAmber, paddingVertical: 7, paddingHorizontal: 9, borderRadius: 11 },
  weekCard: { padding: 18, marginBottom: 14 },
  weekChart: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  day: { alignItems: 'center', gap: 7 },
  dayCheck: { width: 29, height: 29, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  weekCaption: { textAlign: 'center', marginTop: 10 },
  metrics: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  metricCard: { flex: 1, padding: 15, gap: 6 },
  metricHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 4 },
  weightCard: { padding: 18 },
  weightTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  change: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, gap: 3 },
  chartLine: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 17 },
  lineSegment: { flex: 1, height: 2 },
  disclaimer: { marginTop: 15, textAlign: 'center' },
});
