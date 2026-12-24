import { useState } from 'react';
import { Check, Plus } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card, Eyebrow, ProgressBar, SectionHeading } from '@/components/ui';
import { FeedbackState } from '@/components/FeedbackState';
import { meals as initialMeals, nutrition } from '@/mocks/dashboard';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

export function NutritionScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const [added, setAdded] = useState(false);
  const mealLabels = [t.breakfast, t.snack, t.lunch];

  return (
    <Screen>
      <View style={styles.heading}>
        <Eyebrow>{t.today}</Eyebrow>
        <AppText variant="title" weight="bold">{t.foodTitle}</AppText>
        <AppText muted>{t.nutritionSubtitle}</AppText>
      </View>
      <Card style={[styles.summary, { backgroundColor: colors.surfaceWarm }]}>
        <View style={styles.summaryTop}>
          <View><AppText size={12} muted>{t.calories}</AppText><AppText size={34} weight="bold">{nutrition.eaten.toLocaleString()}</AppText></View>
          <View style={[styles.ring, { borderColor: palette.turmeric, backgroundColor: colors.secondarySoft }]}><AppText size={13} weight="bold">62%</AppText></View>
          <View style={styles.goal}><AppText size={12} muted>{t.dailyGoalLabel}</AppText><AppText weight="semibold">{nutrition.goal.toLocaleString()}</AppText></View>
        </View>
        <ProgressBar value={nutrition.eaten / nutrition.goal} />
        <View style={styles.summaryBottom}><AppText size={12} muted>{t.remaining}</AppText><AppText size={12} weight="semibold">{nutrition.goal - nutrition.eaten} kcal</AppText></View>
      </Card>

      <SectionHeading title={t.meals} />
      {initialMeals.length === 0 ? (
        <FeedbackState type="empty" title={t.emptyMealsTitle} description={t.emptyMealsDescription} />
      ) : initialMeals.map((meal, index) => (
          <Card key={meal.title} style={styles.mealCard} delay={index * 50}>
            <View style={[styles.mealIcon, { backgroundColor: colors.accentSoft }]}><AppText size={22}>{meal.icon}</AppText></View>
            <View style={styles.mealInfo}><AppText size={12} muted>{mealLabels[index]}</AppText><AppText weight="semibold">{meal.title}</AppText><AppText size={12} muted>{meal.detail.split(' · ')[1]}</AppText></View>
            <AppText size={13} weight="semibold">{meal.calories} <AppText size={11} muted>kcal</AppText></AppText>
          </Card>
        ))}
      {added ? (
        <Card style={styles.addedMeal}><View style={[styles.mealIcon, { backgroundColor: colors.accentSoft }]}><Check size={18} color={colors.accent} /></View><View style={styles.mealInfo}><AppText size={12} muted>ADDED JUST NOW</AppText><AppText weight="semibold">Sprouts chaat</AppText></View><AppText size={13} weight="semibold">210 kcal</AppText></Card>
      ) : null}
      <Button title={added ? 'Meal added' : t.addMeal} icon={added ? Check : Plus} variant="secondary" onPress={() => setAdded(true)} disabled={added} style={styles.addButton} />
      <View style={styles.note}><AppText size={12} muted>{t.foodValuesNote}</AppText></View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 5, marginTop: 5, marginBottom: 23 },
  summary: { padding: 21, marginBottom: 26, borderRadius: 26 },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  ring: { width: 56, height: 56, borderRadius: 28, borderWidth: 6, alignItems: 'center', justifyContent: 'center' },
  goal: { marginLeft: 'auto', alignItems: 'flex-end', gap: 4 },
  summaryBottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  mealCard: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 10, padding: 14 },
  mealIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  mealInfo: { flex: 1, gap: 3 },
  addedMeal: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 2, padding: 14 },
  addButton: { marginTop: 15 },
  note: { alignItems: 'center', marginTop: 16 },
});
