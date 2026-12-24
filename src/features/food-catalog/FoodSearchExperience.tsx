import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card, ScalePressable } from '@/components/ui';
import { FeedbackState } from '@/components/FeedbackState';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import {
  getFoodsNutritionRecords,
  getFoodNutritionRecords,
  getFoodServings,
  searchFoodCatalog,
} from '@/features/food-catalog/food-catalog-service';
import { calculateNutrition, formatNutritionValue } from '@/features/food-catalog/nutrition-calculator';
import { FoodRecognitionFlow } from '@/features/food-recognition/FoodRecognitionFlow';
import { addMealItem, createIdempotencyKey, deleteMealItem, updateMealItem } from '@/features/meals/meal-service';
import { useMealDiary } from '@/features/meals/use-meal-diary';
import { DailyNutritionDashboard } from '@/features/nutrition/DailyNutritionDashboard';
import type {
  FoodCatalogNutritionRow,
  FoodCatalogSearchRow,
  FoodCatalogServingRow,
  FoodCategory,
  FoodLanguage,
  NutritionPer100g,
} from '@/features/food-catalog/food-types';
import type { MealType } from '@/features/meals/meal-types';

const SEARCH_DELAY_MS = 350;
const categories: FoodCategory[] = [
  'grain',
  'legume',
  'dairy',
  'vegetable',
  'snack',
  'prepared_dish',
  'meat',
  'other',
];

function nutritionPer100g(record: FoodCatalogNutritionRow | undefined): NutritionPer100g {
  return {
    energyKcal: record?.energy_kcal_per_100g ?? null,
    proteinG: record?.protein_g_per_100g ?? null,
    carbohydratesG: record?.carbohydrates_g_per_100g ?? null,
    fatG: record?.fat_g_per_100g ?? null,
    fiberG: record?.fiber_g_per_100g ?? null,
    sugarsG: record?.sugars_g_per_100g ?? null,
    sodiumMg: record?.sodium_mg_per_100g ?? null,
  };
}

export function FoodSearchExperience() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const onAccent = palette.ink;
  const onAccentMuted = 'rgba(5,5,5,0.62)';
  const t = getMessages(language).foodCatalog;
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState<FoodCategory | null>(null);
  const [results, setResults] = useState<FoodCatalogSearchRow[]>([]);
  const [nutritionByFood, setNutritionByFood] = useState<Record<string, FoodCatalogNutritionRow>>({});
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetry, setSearchRetry] = useState(0);
  const [selectedFood, setSelectedFood] = useState<FoodCatalogSearchRow | null>(null);
  const [nutritionRecords, setNutritionRecords] = useState<FoodCatalogNutritionRow[]>([]);
  const [servings, setServings] = useState<FoodCatalogServingRow[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsRetry, setDetailsRetry] = useState(0);
  const [quantityText, setQuantityText] = useState('100');
  const pendingInitialQuantity = useRef<string | null>(null);
  const [selectedServingId, setSelectedServingId] = useState<string | null>(null);
  const [mealType, setMealType] = useState<MealType>('breakfast');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editQuantityText, setEditQuantityText] = useState('');
  const [mutatingItemId, setMutatingItemId] = useState<string | null>(null);
  const mutatingRef = useRef<Set<string>>(new Set());
  const [itemMutationError, setItemMutationError] = useState<string | null>(null);
  const saveIdempotencyKey = useRef<string | null>(null);
  const savingRef = useRef(false);
  // Keys are namespaced per operation: reusing one key across update and
  // delete would make the server reject the second call as a payload conflict.
  const itemIdempotencyKeys = useRef(new Map<string, string>());
  const itemKey = (operation: 'update' | 'delete', itemId: string) => `${operation}:${itemId}`;
  const searchRequestId = useRef(0);
  const {
    selectedDate,
    meals: dailyMeals,
    loading: dailyLoading,
    error: dailyError,
    refresh: refreshDailyMeals,
  } = useMealDiary();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const requestId = ++searchRequestId.current;
    if (!debouncedQuery) {
      return;
    }

    // Loading state must change immediately when a debounced search starts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchLoading(true);
    setSearchError(null);

    void (async () => {
      try {
        const searchResults = await searchFoodCatalog({
          query: debouncedQuery,
          language: language as FoodLanguage,
          category: category ?? undefined,
          limit: 20,
          offset: 0,
        });
        if (requestId !== searchRequestId.current) return;

        setResults(searchResults);
        if (searchResults.length === 0) {
          setNutritionByFood({});
          setSearchLoading(false);
          return;
        }

        try {
          const records = await getFoodsNutritionRecords(searchResults.map((item) => item.id));
          if (requestId !== searchRequestId.current) return;
          setNutritionByFood(
            records.reduce<Record<string, FoodCatalogNutritionRow>>((next, record) => {
              if (!next[record.food_id]) next[record.food_id] = record;
              return next;
            }, {}),
          );
        } catch {
          if (requestId !== searchRequestId.current) return;
          setNutritionByFood({});
        } finally {
          if (requestId === searchRequestId.current) setSearchLoading(false);
        }
      } catch (error) {
        if (requestId !== searchRequestId.current) return;
        setResults([]);
        setNutritionByFood({});
        setSearchError(error instanceof Error ? error.message : 'Food search failed.');
        setSearchLoading(false);
      }
    })();

    return () => {
      searchRequestId.current += 1;
    };
  }, [debouncedQuery, category, language, searchRetry]);

  useEffect(() => {
    if (!selectedFood) {
      return;
    }

    let active = true;
    // Reset detail state when a new catalogue item is selected.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDetailsLoading(true);
    setDetailsError(null);
    setNutritionRecords([]);
    setServings([]);
    setQuantityText(pendingInitialQuantity.current ?? '100');
    pendingInitialQuantity.current = null;
    setSelectedServingId(null);

    void Promise.all([
      getFoodNutritionRecords(selectedFood.id),
      getFoodServings(selectedFood.id),
    ]).then(([records, foodServings]) => {
      if (!active) return;
      setNutritionRecords(records);
      setServings(foodServings);
      setDetailsLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      setDetailsError(error instanceof Error ? error.message : 'Food details failed.');
      setDetailsLoading(false);
    });

    return () => {
      active = false;
    };
  }, [selectedFood, detailsRetry]);

  const quantity = useMemo(() => {
    const parsed = Number(quantityText.trim().replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [quantityText]);

  const per100g = useMemo(
    () => nutritionPer100g(nutritionRecords[0]),
    [nutritionRecords],
  );
  const calculated = quantity ? calculateNutrition(per100g, quantity) : null;

  const categoryLabel = (value: FoodCategory) => {
    const labels: Record<FoodCategory, string> = {
      grain: t.categoryGrain,
      legume: t.categoryLegume,
      dairy: t.categoryDairy,
      vegetable: t.categoryVegetable,
      snack: t.categorySnack,
      prepared_dish: t.categoryPreparedDish,
      meat: t.categoryMeat,
      other: t.categoryOther,
    };
    return labels[value];
  };

  const dietaryLabel = (value: string) => {
    if (value === 'vegetarian') return t.vegetarian;
    if (value === 'vegan') return t.vegan;
    if (value === 'eggetarian') return t.eggetarian;
    if (value === 'non_vegetarian') return t.nonVegetarian;
    return t.unknownDiet;
  };

  const servingName = (serving: FoodCatalogServingRow) => {
    if (language === 'hi') return serving.name_hi;
    if (language === 'mr') return serving.name_mr;
    return serving.name_en;
  };

  const dataStatusLabel = (record: FoodCatalogNutritionRow | undefined) => {
    if (!record) return t.incomplete;
    if (record.data_status === 'estimated') return t.estimated;
    if (record.data_status === 'incomplete') return t.incomplete;
    return t.surveyReference;
  };

  const formatAmount = (value: number | null, unit: 'kcal' | 'g' | 'mg') => (
    value === null ? t.unavailable : `${formatNutritionValue(value, language)} ${unit}`
  );

  const mealTypeLabel = (value: MealType) => {
    if (value === 'breakfast') return t.breakfast;
    if (value === 'lunch') return t.lunch;
    if (value === 'dinner') return t.dinner;
    return t.snack;
  };

  const handleAddMeal = async () => {
    if (!selectedFood || !quantity || saving || savingRef.current) return;

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const idempotencyKey = saveIdempotencyKey.current ?? createIdempotencyKey();
      saveIdempotencyKey.current = idempotencyKey;
      await addMealItem({
        idempotencyKey,
        logDate: selectedDate,
        mealType,
        foodId: selectedFood.id,
        servingId: selectedServingId,
        quantityGrams: quantity,
        language,
      });
      saveIdempotencyKey.current = null;
      setSaveSuccess(t.savedMeal);
      await refreshDailyMeals();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : t.saveMealError);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleUpdateItem = async (itemId: string) => {
    const quantity = Number(editQuantityText.trim().replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setItemMutationError(t.invalidQuantity);
      return;
    }

    if (mutatingRef.current.has(itemId)) return;
    mutatingRef.current.add(itemId);
    setMutatingItemId(itemId);
    setItemMutationError(null);
    try {
      const key = itemKey('update', itemId);
      const idempotencyKey = itemIdempotencyKeys.current.get(key) ?? createIdempotencyKey();
      itemIdempotencyKeys.current.set(key, idempotencyKey);
      await updateMealItem({
        idempotencyKey,
        itemId,
        quantityGrams: quantity,
      });
      itemIdempotencyKeys.current.delete(key);
      setEditingItemId(null);
      setEditQuantityText('');
      await refreshDailyMeals();
    } catch (error) {
      setItemMutationError(error instanceof Error ? error.message : t.saveMealError);
    } finally {
      mutatingRef.current.delete(itemId);
      setMutatingItemId(null);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    if (mutatingRef.current.has(itemId)) return;
    mutatingRef.current.add(itemId);
    setMutatingItemId(itemId);
    setItemMutationError(null);
    try {
      const key = itemKey('delete', itemId);
      const idempotencyKey = itemIdempotencyKeys.current.get(key) ?? createIdempotencyKey();
      itemIdempotencyKeys.current.set(key, idempotencyKey);
      await deleteMealItem({
        idempotencyKey,
        itemId,
      });
      itemIdempotencyKeys.current.delete(key);
      await refreshDailyMeals();
    } catch (error) {
      setItemMutationError(error instanceof Error ? error.message : t.saveMealError);
    } finally {
      mutatingRef.current.delete(itemId);
      setMutatingItemId(null);
    }
  };

  return (
    <Screen scroll={!selectedFood}>
      <View style={styles.heading}>
        <AppText size={28} weight="bold">{t.searchTitle}</AppText>
        <AppText muted>{t.searchPromptDescription}</AppText>
      </View>

      <FoodRecognitionFlow
        language={language}
        visible={!selectedFood}
        onUseFood={(food, grams) => {
          pendingInitialQuantity.current = String(grams);
          setSelectedFood(food);
          saveIdempotencyKey.current = null;
          setSaveSuccess(null);
          setSaveError(null);
        }}
      />

      {selectedFood ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.detailsContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.detailsHeader}>
            <View style={styles.detailsTitle}>
              <AppText size={12} muted>{categoryLabel(selectedFood.category)}</AppText>
              <AppText size={23} weight="bold">{selectedFood.display_name}</AppText>
              <AppText size={12} muted>{t.dietary}: {dietaryLabel(selectedFood.dietary_classification)}</AppText>
            </View>
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Close food details"
              onPress={() => {
                setSelectedFood(null);
                saveIdempotencyKey.current = null;
                setSaveSuccess(null);
                setSaveError(null);
              }}
              style={[styles.closeButton, { backgroundColor: colors.accentSoft }]}
            >
              <X size={18} color={colors.text} />
            </ScalePressable>
          </View>

          {detailsLoading ? (
            <FeedbackState type="loading" title={t.detailsLoading} description="" />
          ) : detailsError ? (
            <FeedbackState
              type="error"
              title={t.detailsErrorTitle}
              description={detailsError || t.detailsErrorDescription}
              actionLabel={t.retry}
              onAction={() => setDetailsRetry((value) => value + 1)}
            />
          ) : (
            <>
              <Card style={styles.detailsCard}>
                <AppText size={17} weight="bold">{t.servingTitle}</AppText>
                {servings.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.servingRow}>
                    {servings.map((serving) => {
                      const selected = selectedServingId === serving.id;
                      return (
                        <ScalePressable
                          key={serving.id}
                          accessibilityRole="button"
                          accessibilityLabel={servingName(serving)}
                          onPress={() => {
                            setSelectedServingId(serving.id);
                            setQuantityText(String(serving.grams));
                            saveIdempotencyKey.current = null;
                            setSaveSuccess(null);
                            setSaveError(null);
                          }}
                          style={[
                            styles.servingChip,
                            {
                              backgroundColor: selected ? colors.accent : colors.accentSoft,
                              borderColor: selected ? colors.accent : colors.border,
                            },
                          ]}
                        >
                          <AppText size={13} weight="semibold" style={{ color: selected ? onAccent : colors.text }}>
                            {servingName(serving)}
                          </AppText>
                          <AppText size={11} style={{ color: selected ? onAccentMuted : colors.muted }}>
                            {formatNutritionValue(serving.grams, language)} g
                          </AppText>
                        </ScalePressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                <View style={styles.quantityField}>
                  <AppText size={13} weight="semibold">{t.customGrams}</AppText>
                  <TextInput
                    value={quantityText}
                    onChangeText={(value) => {
                      setQuantityText(value);
                      setSelectedServingId(null);
                      saveIdempotencyKey.current = null;
                      setSaveSuccess(null);
                      setSaveError(null);
                    }}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    accessibilityLabel={t.customGrams}
                    placeholder={t.customServing}
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.accent}
                    style={[styles.quantityInput, { backgroundColor: colors.surface, borderColor: quantity ? colors.border : palette.danger, color: colors.text }]}
                  />
                  {!quantity ? <AppText size={12} style={{ color: palette.danger }}>{t.invalidQuantity}</AppText> : null}
                </View>
                <View style={styles.selectedWeight}>
                  <AppText size={12} muted>{t.selectedWeight}</AppText>
                  <AppText size={15} weight="bold">{quantity ? `${formatNutritionValue(quantity, language)} g` : t.unavailable}</AppText>
                </View>
              </Card>

              <Card style={styles.detailsCard}>
                <AppText size={17} weight="bold">{t.mealCategory}</AppText>
                <View style={styles.mealCategoryRow}>
                  {(['breakfast', 'lunch', 'dinner', 'snack'] as MealType[]).map((value) => {
                    const selected = mealType === value;
                    return (
                      <ScalePressable
                        key={value}
                        accessibilityRole="button"
                        accessibilityLabel={mealTypeLabel(value)}
                        onPress={() => {
                          setMealType(value);
                          saveIdempotencyKey.current = null;
                          setSaveSuccess(null);
                          setSaveError(null);
                        }}
                        style={[
                          styles.mealCategoryChip,
                          {
                            backgroundColor: selected ? colors.accent : colors.surface,
                            borderColor: selected ? colors.accent : colors.border,
                          },
                        ]}
                      >
                        <AppText
                          size={12}
                          weight="semibold"
                          style={selected ? { color: onAccent } : undefined}
                        >
                          {mealTypeLabel(value)}
                        </AppText>
                      </ScalePressable>
                    );
                  })}
                </View>
                {saveError ? <AppText size={12} style={{ color: palette.danger }}>{saveError}</AppText> : null}
                {saveSuccess ? <AppText size={12} weight="semibold" style={{ color: colors.accentText }}>{saveSuccess}</AppText> : null}
                <Button
                  title={saving ? t.addingToMeal : t.addToMeal}
                  onPress={() => void handleAddMeal()}
                  disabled={saving || !quantity}
                  style={styles.addMealButton}
                />
              </Card>

              <Card style={styles.detailsCard}>
                <View style={styles.nutritionHeader}>
                  <AppText size={17} weight="bold">{t.calculatedNutrition}</AppText>
                  <AppText size={11} muted>{dataStatusLabel(nutritionRecords[0])}</AppText>
                </View>
                <View style={styles.nutrientGrid}>
                  {[
                    [getMessages(language).calories, calculated?.energyKcal ?? null, 'kcal'],
                    [getMessages(language).protein, calculated?.proteinG ?? null, 'g'],
                    [t.carbohydrates, calculated?.carbohydratesG ?? null, 'g'],
                    [getMessages(language).fat, calculated?.fatG ?? null, 'g'],
                    [t.fibre, calculated?.fiberG ?? null, 'g'],
                    [t.sugar, calculated?.sugarsG ?? null, 'g'],
                    [t.sodium, calculated?.sodiumMg ?? null, 'mg'],
                  ].map(([label, value, unit]) => (
                    <View key={String(label)} style={[styles.nutrient, { borderColor: colors.border }]}>
                      <AppText size={12} muted>{String(label)}</AppText>
                      <AppText size={16} weight="bold">{formatAmount(value as number | null, unit as 'kcal' | 'g' | 'mg')}</AppText>
                    </View>
                  ))}
                </View>
              </Card>
            </>
          )}
        </ScrollView>
      ) : (
        <>
          <DailyNutritionDashboard variant="full" />
          <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Search size={18} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t.searchPlaceholder}
              placeholderTextColor={colors.muted}
              selectionColor={colors.accent}
              returnKeyType="search"
              accessibilityLabel={t.searchTitle}
              style={[styles.searchInput, { color: colors.text }]}
            />
            {query.length > 0 ? (
              <ScalePressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')}>
                <X size={17} color={colors.muted} />
              </ScalePressable>
            ) : null}
          </View>

          <View style={styles.categoryHeader}>
            <AppText size={13} weight="semibold">{t.categories}</AppText>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
            <ScalePressable
              accessibilityRole="button"
              onPress={() => setCategory(null)}
              style={[styles.categoryChip, { backgroundColor: !category ? colors.accent : colors.surface, borderColor: colors.border }]}
            >
              <AppText size={12} weight="semibold" style={!category ? { color: onAccent } : undefined}>{t.allCategories}</AppText>
            </ScalePressable>
            {categories.map((value) => {
              const selected = category === value;
              return (
                <ScalePressable
                  key={value}
                  accessibilityRole="button"
                  onPress={() => setCategory(value)}
                  style={[styles.categoryChip, { backgroundColor: selected ? colors.accent : colors.surface, borderColor: colors.border }]}
                >
                  <AppText size={12} weight="semibold" style={selected ? { color: onAccent } : undefined}>{categoryLabel(value)}</AppText>
                </ScalePressable>
              );
            })}
          </ScrollView>

          {searchLoading ? (
            <FeedbackState type="loading" title={t.searchLoading} description="" />
          ) : searchError ? (
            <FeedbackState
              type="error"
              title={t.detailsErrorTitle}
              description={searchError}
              actionLabel={t.retry}
              onAction={() => setSearchRetry((value) => value + 1)}
            />
          ) : !debouncedQuery ? (
            <FeedbackState type="empty" title={t.searchPromptTitle} description={t.searchPromptDescription} />
          ) : results.length === 0 ? (
            <FeedbackState type="empty" title={t.searchEmptyTitle} description={t.searchEmptyDescription} />
          ) : (
            <View style={styles.results}>
              {results.map((food) => {
                const record = nutritionByFood[food.id];
                return (
                  <ScalePressable
                    key={food.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${food.display_name}`}
                    onPress={() => setSelectedFood(food)}
                  >
                    <Card style={styles.resultCard}>
                      <View style={styles.resultTop}>
                        <View style={styles.resultName}>
                          <AppText size={16} weight="semibold">{food.display_name}</AppText>
                          <AppText size={12} muted>{categoryLabel(food.category)} · {dietaryLabel(food.dietary_classification)}</AppText>
                        </View>
                        <AppText size={11} muted>{dataStatusLabel(record)}</AppText>
                      </View>
                      <View style={styles.resultNutrition}>
                        <AppText size={12} muted>{t.per100g}</AppText>
                        <AppText size={13} weight="semibold">
                          {formatAmount(record?.energy_kcal_per_100g ?? null, 'kcal')}
                        </AppText>
                        <AppText size={13} weight="semibold">
                          {formatAmount(record?.protein_g_per_100g ?? null, 'g')} {getMessages(language).protein}
                        </AppText>
                      </View>
                    </Card>
                  </ScalePressable>
                );
              })}
            </View>
          )}
          <View style={styles.savedSection}>
            <AppText size={18} weight="bold" style={styles.savedHeading}>{t.savedMeals}</AppText>
            {dailyLoading ? (
              <FeedbackState type="loading" title={t.detailsLoading} description="" />
            ) : dailyError ? (
              <FeedbackState
                type="error"
                title={t.detailsErrorTitle}
                description={dailyError}
                actionLabel={t.retry}
                onAction={() => void refreshDailyMeals()}
              />
            ) : dailyMeals.length === 0 ? (
              <FeedbackState type="empty" title={t.noSavedMeals} description={t.searchPromptDescription} />
            ) : (
              <View style={styles.savedMeals}>
                {dailyMeals.map((meal) => (
                  <Card key={meal.id} style={styles.savedMealCard}>
                    <AppText size={15} weight="bold">{mealTypeLabel(meal.meal_type)}</AppText>
                    {(meal.items ?? []).map((item) => (
                      <View key={item.id} style={[styles.savedItem, { borderTopColor: colors.border }]}>
                        {editingItemId === item.id ? (
                          <View style={styles.editRow}>
                            <View style={styles.editQuantity}>
                              <AppText size={12} muted>{t.editQuantity}</AppText>
                              <TextInput
                                value={editQuantityText}
                                onChangeText={(value) => {
                                  setEditQuantityText(value);
                                  itemIdempotencyKeys.current.delete(itemKey('update', item.id));
                                }}
                                keyboardType="decimal-pad"
                                inputMode="decimal"
                                accessibilityLabel={t.editQuantity}
                                selectionColor={colors.accent}
                                style={[styles.editInput, { borderColor: colors.border, color: colors.text }]}
                              />
                            </View>
                            <Button
                              title={mutatingItemId === item.id ? t.editing : t.saveQuantity}
                              compact
                              disabled={mutatingItemId === item.id}
                              onPress={() => void handleUpdateItem(item.id)}
                            />
                          </View>
                        ) : (
                          <View style={styles.savedItemTop}>
                            <View style={styles.savedItemName}>
                              <AppText size={15} weight="semibold">{item.food_name_snapshot}</AppText>
                              <AppText size={12} muted>
                                {formatNutritionValue(item.quantity_grams, language)} g · {formatAmount(item.calories_snapshot, 'kcal')}
                              </AppText>
                            </View>
                            <View style={styles.savedItemActions}>
                              <ScalePressable
                                accessibilityRole="button"
                                accessibilityLabel={t.editQuantity}
                                onPress={() => {
                                  setEditingItemId(item.id);
                                  setEditQuantityText(String(item.quantity_grams));
                                  setItemMutationError(null);
                                }}
                                style={styles.textAction}
                              >
                                <AppText size={12} weight="semibold" style={{ color: colors.accentText }}>{t.editQuantity}</AppText>
                              </ScalePressable>
                              <ScalePressable
                                accessibilityRole="button"
                                accessibilityLabel={t.deleteItem}
                                disabled={mutatingItemId === item.id}
                                onPress={() => void handleDeleteItem(item.id)}
                                style={styles.textAction}
                              >
                                <AppText size={12} weight="semibold" style={{ color: palette.danger }}>{t.deleteItem}</AppText>
                              </ScalePressable>
                            </View>
                          </View>
                        )}
                      </View>
                    ))}
                    {itemMutationError ? (
                      <AppText size={12} style={{ color: palette.danger }}>{itemMutationError}</AppText>
                    ) : null}
                  </Card>
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4, marginTop: 4, marginBottom: 16 },
  searchBox: { minHeight: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  searchInput: { flex: 1, minHeight: 48, fontSize: 15 },
  categoryHeader: { marginTop: 16, marginBottom: 8 },
  categoryRow: { gap: 8, paddingBottom: 12 },
  categoryChip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  results: { gap: 12 },
  resultCard: { padding: 16 },
  resultTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  resultName: { flex: 1, gap: 4 },
  resultNutrition: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  detailsContent: { paddingBottom: 32 },
  detailsHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 },
  detailsTitle: { flex: 1, gap: 4, paddingRight: 12 },
  closeButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  detailsCard: { marginBottom: 12 },
  servingRow: { gap: 8, paddingVertical: 12 },
  servingChip: { minWidth: 112, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  quantityField: { gap: 8 },
  quantityInput: { minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, fontSize: 16 },
  selectedWeight: { marginTop: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mealCategoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  mealCategoryChip: { borderRadius: 999, borderWidth: 1, minHeight: 40, paddingHorizontal: 12, justifyContent: 'center' },
  addMealButton: { marginTop: 8 },
  nutritionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  nutrientGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  nutrient: { width: '48%', borderWidth: 1, borderRadius: 14, padding: 12, gap: 4 },
  savedSection: { marginTop: 24 },
  savedHeading: { marginBottom: 12 },
  savedMeals: { gap: 12 },
  savedMealCard: { padding: 16, gap: 8 },
  savedItem: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  savedItemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  savedItemName: { flex: 1, gap: 4 },
  savedItemActions: { alignItems: 'flex-end', gap: 8 },
  textAction: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  editRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  editQuantity: { flex: 1, gap: 8 },
  editInput: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 15 },
});
