import { Footprints, Heart, Moon, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Card, ProgressBar, SectionHeading } from '@/components/ui';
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
      <View style={styles.heading}><AppText size={13} muted>{t.today}</AppText><AppText size={28} weight="bold">{t.activityScreenTitle}</AppText><AppText muted>{t.activitySubtitle}</AppText></View>
      <Card style={styles.hero}>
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
  heading: { gap: 4, marginTop: 8, marginBottom: 24 },
  hero: { padding: 24, marginBottom: 16 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  steps: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 16, marginBottom: 12 },
  goalLine: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  stats: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  stat: { flex: 1, minHeight: 120, padding: 16, justifyContent: 'center', gap: 8, alignItems: 'flex-start' },
  statValue: { marginTop: 4 },
  weekCard: { paddingTop: 24, paddingHorizontal: 24, paddingBottom: 16, marginBottom: 16 },
  chart: { flexDirection: 'row', height: 136, justifyContent: 'space-between', alignItems: 'flex-end', paddingBottom: 8 },
  barGroup: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  barTrack: { width: 18, height: '80%', borderRadius: 8, justifyContent: 'flex-end', overflow: 'hidden' },
  bar: { width: '100%', borderRadius: 8 },
  weekSummary: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, flexDirection: 'row', justifyContent: 'space-between' },
  tip: { flexDirection: 'row', gap: 12, padding: 16 },
  tipText: { flex: 1, gap: 4 },
  tipCopy: { lineHeight: 20 },
  disclaimer: { marginTop: 16, textAlign: 'center' },
});
