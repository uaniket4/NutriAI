import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { FeedbackState } from '@/components/FeedbackState';
import { AppText, Card, ScalePressable } from '@/components/ui';
import { aggregateDailyNutrition, type NutritionTotals } from '@/features/meals/daily-nutrition';
import { formatLocalLogDate, shiftLocalLogDate } from '@/features/meals/meal-date';
import type { MealType } from '@/features/meals/meal-types';
import { useMealDiary } from '@/features/meals/use-meal-diary';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { formatNutritionValue } from '@/features/food-catalog/nutrition-calculator';

type Props = {
  variant?: 'compact' | 'full';
};

function mealLabel(mealType: MealType, messages: ReturnType<typeof getMessages>) {
  return messages.foodCatalog[mealType];
}

export function DailyNutritionDashboard({ variant = 'full' }: Props) {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const messages = getMessages(language);
  const t = messages.dashboard;
  const {
    selectedDate,
    meals,
    loading,
    error,
    setSelectedDate,
    refresh,
  } = useMealDiary();
  const summary = useMemo(() => aggregateDailyNutrition(meals), [meals]);

  const formatNutrient = (value: number | null, unit: string) => (
    value === null
      ? t.unavailable
      : `${formatNutritionValue(value, language)} ${unit}`
  );

  const renderDateSwitcher = () => (
    <View style={styles.dateHeader}>
      <View style={styles.dateTitle}>
        <AppText size={12} muted>{t.diaryDate}</AppText>
        <AppText size={15} weight="semibold">
          {formatLocalLogDate(selectedDate, language === 'en' ? 'en-IN' : language === 'hi' ? 'hi-IN' : 'mr-IN')}
        </AppText>
      </View>
      <View style={styles.dateActions}>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.previousDay}
          onPress={() => setSelectedDate(shiftLocalLogDate(selectedDate, -1))}
          style={[styles.dateButton, { backgroundColor: colors.accentSoft }]}
        >
          <ChevronLeft size={18} color={colors.text} />
        </ScalePressable>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.nextDay}
          onPress={() => setSelectedDate(shiftLocalLogDate(selectedDate, 1))}
          style={[styles.dateButton, { backgroundColor: colors.accentSoft }]}
        >
          <ChevronRight size={18} color={colors.text} />
        </ScalePressable>
      </View>
    </View>
  );

  const renderNutrient = (label: string, value: number | null, unit: string) => (
    <View key={label} style={[styles.nutrient, { borderColor: colors.border }]}>
      <AppText size={11} muted>{label}</AppText>
      <AppText size={14} weight="semibold">{formatNutrient(value, unit)}</AppText>
    </View>
  );

  const renderTotals = (totals: NutritionTotals, includeFibre: boolean) => (
    <View style={styles.nutrientGrid}>
      {renderNutrient(messages.calories, totals.calories, 'kcal')}
      {renderNutrient(messages.protein, totals.protein, 'g')}
      {renderNutrient(messages.carbs, totals.carbohydrates, 'g')}
      {renderNutrient(messages.fat, totals.fat, 'g')}
      {includeFibre ? renderNutrient(messages.foodCatalog.fibre, totals.fibre, 'g') : null}
    </View>
  );

  return (
    <View style={styles.container}>
      <Card style={styles.summaryCard}>
        {renderDateSwitcher()}
        <View style={styles.sectionTitle}>
          <AppText size={18} weight="bold">{t.dailySummary}</AppText>
          <AppText size={11} muted>{t.consumed}</AppText>
        </View>
        {loading ? (
          <FeedbackState type="loading" title={t.loading} description="" />
        ) : error ? (
          <FeedbackState
            type="error"
            title={t.loadError}
            description={t.offlineError}
            actionLabel={t.retry}
            onAction={() => void refresh()}
          />
        ) : (
          <>
            {renderTotals(summary.totals, true)}
            <AppText size={12} muted style={styles.targetsNote}>{t.targetsNotSet}</AppText>
            {summary.itemCount === 0 ? <AppText size={12} muted>{t.noMeals}</AppText> : null}
          </>
        )}
      </Card>

      {variant === 'full' && !loading && !error ? (
        <View style={styles.mealSection}>
          <AppText size={18} weight="bold" style={styles.mealHeading}>{t.mealSummaries}</AppText>
          {summary.meals.map((meal) => (
            <Card key={meal.mealType} style={styles.mealCard}>
              <View style={styles.mealTitle}>
                <AppText size={15} weight="semibold">{mealLabel(meal.mealType, messages)}</AppText>
                <AppText size={12} muted>
                  {formatNutritionValue(meal.itemCount, language)} {t.items}
                </AppText>
              </View>
              {renderTotals(meal.totals, true)}
            </Card>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  summaryCard: { padding: 16 },
  dateHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  dateTitle: { gap: 4 },
  dateActions: { flexDirection: 'row', gap: 8 },
  dateButton: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12 },
  nutrientGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  nutrient: { width: '48%', borderWidth: 1, borderRadius: 14, padding: 12, gap: 4 },
  targetsNote: { marginTop: 12 },
  mealSection: { gap: 12 },
  mealHeading: { marginBottom: 4 },
  mealCard: { padding: 16 },
  mealTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 },
});
