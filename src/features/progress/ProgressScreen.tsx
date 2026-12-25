import { Crown, Flame, Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react-native';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { FeedbackState } from '@/components/FeedbackState';
import { Screen } from '@/components/Screen';
import { AppText, Button, Card, Eyebrow, SectionHeading } from '@/components/ui';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { usePremium } from '@/features/premium/premium-store';
import { buildWeekStats, trendDirection, type TrendDirection, type WeekStats } from '@/features/progress/week-stats';
import { useNutritionInsights } from '@/features/progress/use-nutrition-insights';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

const TREND_ICONS: Record<Exclude<TrendDirection, 'unknown'>, LucideIcon> = {
  up: TrendingUp,
  down: TrendingDown,
  steady: Minus,
};

function formatGrams(value: number): string {
  return `${Math.round(value)}g`;
}

function formatKcal(value: number): string {
  return `${Math.round(value)}`;
}

function trendLabelFor(direction: TrendDirection, ti: ReturnType<typeof getMessages>['insights']): string {
  if (direction === 'up') return ti.trendUp;
  if (direction === 'down') return ti.trendDown;
  return ti.trendSteady;
}

function MacroRow({
  label,
  avg,
  unit,
  direction,
  trendLabel,
  vsLabel,
  colors,
}: {
  label: string;
  avg: number | null;
  unit: string;
  direction: TrendDirection;
  trendLabel: string;
  vsLabel: string;
  colors: ReturnType<typeof useTheme>;
}) {
  if (avg === null) return null;
  const Icon = direction === 'unknown' ? null : TREND_ICONS[direction];
  const tone = direction === 'up' ? colors.accent : direction === 'down' ? colors.secondary : colors.muted;
  return (
    <View style={styles.macroRow}>
      <View style={styles.macroLabel}>
        <AppText size={14} weight="semibold">{label}</AppText>
        <AppText size={11} muted>{unit}</AppText>
      </View>
      <AppText size={16} weight="bold">{formatGrams(avg)}</AppText>
      {Icon ? (
        <View style={[styles.trendChip, { borderColor: colors.border }]}>
          <Icon size={13} color={tone} />
          <AppText size={11} weight="semibold" style={{ color: tone }}>{trendLabel}</AppText>
          <AppText size={10} muted>{vsLabel}</AppText>
        </View>
      ) : null}
    </View>
  );
}

function WeekReviewCard({ stats, ti }: { stats: WeekStats; ti: ReturnType<typeof getMessages>['insights'] }) {
  const colors = useTheme();
  return (
    <Card style={styles.weekCard}>
      <View style={styles.weekChart}>
        {stats.days.map((day) => (
          <View key={day.date} style={styles.day}>
            <View style={[styles.dayDot, { backgroundColor: day.meals > 0 ? colors.accent : colors.track }]} />
          </View>
        ))}
      </View>
      <AppText size={13} weight="semibold">{ti.daysLogged.replace('{count}', String(stats.loggedDays))}</AppText>
      <AppText size={12} muted style={styles.weekCaption}>{ti.mealsLoggedWeek.replace('{count}', String(stats.meals))}</AppText>
      <View style={[styles.totalsRow, { borderTopColor: colors.border }]}>
        <View style={styles.total}>
          <AppText size={11} muted>kcal</AppText>
          <AppText size={15} weight="bold">{formatKcal(stats.calories)}</AppText>
        </View>
        <View style={styles.total}>
          <AppText size={11} muted>{ti.proteinLabel}</AppText>
          <AppText size={15} weight="bold">{formatGrams(stats.proteinG)}</AppText>
        </View>
        <View style={styles.total}>
          <AppText size={11} muted>{ti.fibreLabel}</AppText>
          <AppText size={15} weight="bold">{formatGrams(stats.fibreG)}</AppText>
        </View>
      </View>
    </Card>
  );
}

function TrendCard({ daily, caption }: { daily: { date: string; calories: number }[]; caption: string }) {
  const colors = useTheme();
  const max = Math.max(...daily.map((day) => day.calories), 1);
  return (
    <Card style={styles.trendCard}>
      <View style={styles.trendBars}>
        {daily.map((day) => (
          <View key={day.date} style={styles.trendBarWrap}>
            <View
              style={[
                styles.trendBar,
                {
                  height: Math.max(4, Math.round((day.calories / max) * 72)),
                  backgroundColor: day.calories > 0 ? colors.accent : colors.track,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <AppText size={11} muted style={styles.weekCaption}>{caption}</AppText>
    </Card>
  );
}

export function ProgressScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const ti = t.insights;
  const { isPremium } = usePremium();
  const { state, refresh } = useNutritionInsights();

  const insights = state.status === 'ready' ? state.insights : null;
  const stats = insights ? buildWeekStats(insights) : null;
  const locked = !isPremium || state.status === 'locked';
  const loading = !locked && (state.status === 'idle' || state.status === 'loading');
  const empty = insights !== null && insights.loggedDays === 0;

  return (
    <Screen>
      <View style={styles.heading}>
        <Eyebrow>{t.today}</Eyebrow>
        <AppText variant="title" weight="bold">{t.progressScreenTitle}</AppText>
        <AppText muted>{t.progressSubtitle}</AppText>
      </View>

      {locked ? (
        <Card style={styles.lockedCard}>
          <View style={[styles.lockedIcon, { backgroundColor: palette.turmeric }]}>
            <Crown size={22} color={palette.leafDeep} />
          </View>
          <AppText size={17} weight="bold" style={styles.lockedTitle}>{ti.lockedTitle}</AppText>
          <AppText size={13} muted style={styles.lockedBody}>{ti.lockedBody}</AppText>
          <Button title={t.premium.goPremium} onPress={() => router.push('/paywall')} compact style={styles.lockedButton} />
        </Card>
      ) : loading ? (
        <FeedbackState type="loading" title={ti.trendTitle} description="" />
      ) : state.status === 'error' ? (
        <FeedbackState
          type="error"
          title={ti.errorTitle}
          description={ti.errorBody}
          actionLabel={t.auth.tryAgain}
          onAction={() => void refresh()}
        />
      ) : empty || !stats ? (
        <FeedbackState type="empty" title={ti.emptyTitle} description={ti.emptyBody} />
      ) : (
        <>
          <Card style={[styles.streakCard, { backgroundColor: colors.secondarySoft, borderColor: palette.turmeric }]}>
            <View style={[styles.flame, { backgroundColor: palette.turmeric }]}>
              <Flame color={palette.leafDeep} size={21} />
            </View>
            <View style={styles.streakText}>
              <AppText size={12} muted>{ti.streakTitle}</AppText>
              <AppText size={25} weight="bold">{insights?.streakDays ?? 0}</AppText>
            </View>
            <AppText size={11} muted style={styles.streakUnit}>{ti.streakSubtitle}</AppText>
          </Card>

          <SectionHeading title={ti.weeklyReview} />
          <WeekReviewCard stats={stats.thisWeek} ti={ti} />

          <SectionHeading title={ti.macroTitle} />
          <Card style={styles.macroCard}>
            <MacroRow
              label={ti.proteinLabel}
              avg={stats.thisWeek.avgProteinG}
              unit={ti.avgPerDay}
              direction={trendDirection(stats.thisWeek.avgProteinG, stats.lastWeek.avgProteinG)}
              trendLabel={trendLabelFor(trendDirection(stats.thisWeek.avgProteinG, stats.lastWeek.avgProteinG), ti)}
              vsLabel={ti.vsLastWeek}
              colors={colors}
            />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <MacroRow
              label={ti.fibreLabel}
              avg={stats.thisWeek.avgFibreG}
              unit={ti.avgPerDay}
              direction={trendDirection(stats.thisWeek.avgFibreG, stats.lastWeek.avgFibreG)}
              trendLabel={trendLabelFor(trendDirection(stats.thisWeek.avgFibreG, stats.lastWeek.avgFibreG), ti)}
              vsLabel={ti.vsLastWeek}
              colors={colors}
            />
          </Card>

          <SectionHeading title={ti.trendTitle} />
          <TrendCard daily={(insights?.daily ?? []).slice(-14)} caption={ti.trendCaption} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4, marginTop: 8, marginBottom: 24 },
  lockedCard: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 24, gap: 10 },
  lockedIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  lockedTitle: { textAlign: 'center' },
  lockedBody: { textAlign: 'center', lineHeight: 19, marginBottom: 8 },
  lockedButton: { alignSelf: 'stretch' },
  streakCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24, padding: 20 },
  flame: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  streakText: { flex: 1, gap: 4 },
  streakUnit: { alignSelf: 'flex-end' },
  weekCard: { padding: 20, marginBottom: 16 },
  weekChart: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  day: { alignItems: 'center' },
  dayDot: { width: 12, height: 12, borderRadius: 6 },
  weekCaption: { textAlign: 'center', marginTop: 8 },
  totalsRow: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 16, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
  total: { alignItems: 'center', gap: 2 },
  macroCard: { paddingVertical: 8, marginBottom: 24 },
  macroRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  macroLabel: { flex: 1, gap: 2 },
  trendChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 10, paddingVertical: 5, paddingHorizontal: 8 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 16 },
  trendCard: { padding: 20, marginBottom: 24 },
  trendBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 76 },
  trendBarWrap: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  trendBar: { width: '100%', borderRadius: 4 },
});
