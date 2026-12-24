import { Footprints, Heart, Moon, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Card, Eyebrow, ProgressBar, SectionHeading } from '@/components/ui';
import { activityDays } from '@/mocks/dashboard';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';

export function ActivityScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const stats = [
    { icon: Footprints, value: '6,240', label: t.steps },
    { icon: Heart, value: '38', label: t.minutes },
    { icon: Moon, value: '7h 42m', label: 'sleep' },
  ];

  return (
    <Screen>
      <View style={styles.heading}><Eyebrow>{t.today}</Eyebrow><AppText variant="title" weight="bold">{t.activityScreenTitle}</AppText><AppText muted>{t.activitySubtitle}</AppText></View>
      <Card style={[styles.hero, { backgroundColor: colors.surfaceWarm }]}>
        <View style={styles.heroTop}><View style={[styles.icon, { backgroundColor: colors.accentSoft }]}><Footprints size={18} color={colors.accent} /></View><AppText size={12} muted>{t.todayMovement}</AppText></View>
        <View style={styles.steps}><AppText size={42} weight="bold">6,240</AppText><AppText size={15} muted>{t.steps}</AppText></View>
        <ProgressBar value={0.72} />
        <View style={styles.goalLine}><AppText size={12} muted>Daily goal</AppText><AppText size={12} weight="semibold">8,500 steps</AppText></View>
      </Card>

      <View style={styles.stats}>
        {stats.slice(1).map(({ icon: Icon, value, label }) => <Card key={label} style={styles.stat}><Icon color={colors.accent} size={19} /><AppText size={20} weight="bold" style={styles.statValue}>{value}</AppText><AppText size={11} muted>{label}</AppText></Card>)}
      </View>

      <SectionHeading title={t.weeklyActivity} />
      <Card style={styles.weekCard}>
        <View style={styles.chart}>
          {activityDays.map((day, index) => (
            <View key={`${day.label}-${index}`} style={styles.barGroup}>
              <View style={[styles.barTrack, { backgroundColor: colors.track }]}><View style={[styles.bar, { height: `${day.value * 100}%`, backgroundColor: index === 3 ? colors.accent : colors.secondary }]} /></View>
              <AppText size={11} muted>{day.label}</AppText>
            </View>
          ))}
        </View>
        <View style={[styles.weekSummary, { borderTopColor: colors.border }]}><AppText size={13} muted>Weekly average</AppText><AppText size={13} weight="semibold">5,840 steps / day</AppText></View>
      </Card>

      <Card style={[styles.tip, { backgroundColor: colors.accentSoft }]}>
        <Sparkles size={17} color={colors.accent} />
        <View style={styles.tipText}><AppText weight="semibold">A gentle nudge</AppText><AppText size={13} muted style={styles.tipCopy}>{t.activityTip}</AppText></View>
      </Card>
      <AppText size={11} muted style={styles.disclaimer}>Activity metrics are illustrative sample data.</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 5, marginTop: 5, marginBottom: 22 },
  hero: { padding: 21, marginBottom: 13, borderRadius: 26 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  steps: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 15, marginBottom: 10 },
  goalLine: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 11 },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 25 },
  stat: { flex: 1, minHeight: 112, padding: 13, justifyContent: 'center', gap: 6, alignItems: 'flex-start' },
  statValue: { marginTop: 3 },
  weekCard: { paddingTop: 20, paddingHorizontal: 20, marginBottom: 14 },
  chart: { flexDirection: 'row', height: 135, justifyContent: 'space-between', alignItems: 'flex-end', paddingBottom: 9 },
  barGroup: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 7 },
  barTrack: { width: 17, height: '83%', borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
  bar: { width: '100%', borderRadius: 8 },
  weekSummary: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 13, paddingBottom: 3, flexDirection: 'row', justifyContent: 'space-between' },
  tip: { flexDirection: 'row', gap: 11, padding: 16 },
  tipText: { flex: 1, gap: 5 },
  tipCopy: { lineHeight: 19 },
  disclaimer: { marginTop: 12, textAlign: 'center' },
});
