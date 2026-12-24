import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HomeScreen } from '@/features/home/HomeScreen';
import { getLocalLogDate, shiftLocalLogDate } from '@/features/meals/meal-date';
import { useMealDiaryStore } from '@/features/meals/meal-diary-store';
import type { MealLogItemRow, MealLogRow, MealType } from '@/features/meals/meal-types';
import { NutritionScreen } from '@/features/nutrition/NutritionScreen';
import { getMessages } from '@/i18n/translations';
import type { Language } from '@/i18n/language';

const { getDailyMealsMock } = vi.hoisted(() => ({ getDailyMealsMock: vi.fn() }));

vi.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}));

vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: vi.fn() },
}));

vi.mock('react-native', async () => {
  const ReactModule = await import('react');
  const nativeElement = (type: string) => function NativeElement({
    children,
    ...props
  }: { children?: React.ReactNode; [key: string]: unknown }) {
    return ReactModule.createElement(type, props, children);
  };
  return {
    View: nativeElement('view'),
    Pressable: nativeElement('pressable'),
    ScrollView: nativeElement('scrollview'),
    TextInput: nativeElement('textinput'),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  };
});

vi.mock('expo-router', async () => {
  const ReactModule = await import('react');
  return {
    Link: ({ children }: { children?: React.ReactNode }) => ReactModule.createElement('link', null, children),
    router: { push: vi.fn() },
  };
});

vi.mock('expo-linking', () => ({
  openURL: vi.fn(),
}));

vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return {
    ArrowRight: Icon,
    Bell: Icon,
    Camera: Icon,
    Check: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    Crown: Icon,
    Download: Icon,
    Flame: Icon,
    ImagePlus: Icon,
    Leaf: Icon,
    Search: Icon,
    Sparkles: Icon,
    Trash2: Icon,
    X: Icon,
  };
});

vi.mock('@/components/Screen', async () => {
  const ReactModule = await import('react');
  return {
    Screen: ({ children }: { children?: React.ReactNode }) => ReactModule.createElement('screen', null, children),
  };
});

vi.mock('@/components/ui', async () => {
  const ReactModule = await import('react');
  const component = (type: string) => function UIElement({
    children,
    title,
  }: { children?: React.ReactNode; title?: string }) {
    return ReactModule.createElement(type, null, children ?? title);
  };
  return {
    AppText: component('text'),
    Avatar: component('avatar'),
    Button: component('button'),
    Card: component('card'),
    Eyebrow: component('eyebrow'),
    Pill: component('pill'),
    ProgressBar: component('progress'),
    ScalePressable: function ScalePressableMock({
      children,
      title,
      ...props
    }: { children?: React.ReactNode; title?: string; [key: string]: unknown }) {
      return ReactModule.createElement('pressable', props, children ?? title);
    },
    SectionHeading: component('heading'),
  };
});

vi.mock('@/components/FeedbackState', async () => {
  const ReactModule = await import('react');
  return {
    FeedbackState: ({ title }: { title: string }) => ReactModule.createElement('text', null, title),
  };
});

vi.mock('@/features/premium/premium-store', () => ({
  usePremium: () => ({ isPremium: false, expiresAt: null, availability: { status: 'unavailable' }, purchasesAvailable: false }),
}));

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    profile: { display_name: 'Test User' },
    session: { user: { id: 'user-a' } },
  }),
}));

vi.mock('@/features/meals/meal-service', () => ({
  addMealItem: vi.fn(),
  createIdempotencyKey: vi.fn(),
  deleteMealItem: vi.fn(),
  getDailyMeals: getDailyMealsMock,
  updateMealItem: vi.fn(),
}));

vi.mock('@/features/food-catalog/food-catalog-service', () => ({
  getFoodsNutritionRecords: vi.fn(),
  getFoodNutritionRecords: vi.fn(),
  getFoodServings: vi.fn(),
  searchFoodCatalog: vi.fn(),
}));

vi.mock('@/features/food-recognition/food-recognition-service', () => ({
  FoodRecognitionError: class FoodRecognitionError extends Error {},
  recognizeFoods: vi.fn(),
}));

vi.mock('@/state/app-store', () => ({
  useAppStore: (selector: (state: { language: Language; theme: 'light' }) => unknown) =>
    selector({ language: 'en', theme: 'light' }),
}));

vi.mock('@/theme/use-theme', () => ({
  useTheme: () => ({
    accent: '#123456',
    accentSoft: '#abcdef',
    border: '#dddddd',
    muted: '#777777',
    secondary: '#555555',
    surface: '#ffffff',
    text: '#111111',
    track: '#eeeeee',
  }),
}));

const categories: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const rendererInstances: ReactTestRenderer[] = [];

function mealItem(date: string, calories: number): MealLogItemRow {
  return {
    id: `item-${date}`,
    meal_log_id: `meal-${date}`,
    food_id: 'food-id',
    serving_id: null,
    food_name_snapshot: 'Test food',
    serving_name_snapshot: null,
    quantity_grams: 100,
    energy_kcal_basis_per_100g: calories,
    protein_g_basis_per_100g: 10,
    carbohydrates_g_basis_per_100g: 20,
    fat_g_basis_per_100g: 4,
    fiber_g_basis_per_100g: 5,
    sugars_g_basis_per_100g: null,
    sodium_mg_basis_per_100g: 20,
    calories_snapshot: calories,
    protein_snapshot: 10,
    carbohydrates_snapshot: 20,
    fat_snapshot: 4,
    fibre_snapshot: 5,
    sugar_snapshot: null,
    sodium_snapshot: 20,
    source_id: 'source',
    source_reference: 'reference',
    data_status: 'survey_reference',
    source_context: 'test',
    created_at: `${date}T12:00:00Z`,
    updated_at: `${date}T12:00:00Z`,
  };
}

function meal(date: string, calories: number, mealType: MealType = 'breakfast'): MealLogRow {
  return {
    id: `meal-${date}`,
    log_date: date,
    meal_type: mealType,
    notes: null,
    created_at: `${date}T12:00:00Z`,
    updated_at: `${date}T12:00:00Z`,
    items: [mealItem(date, calories)],
  };
}

function displayedTotals(dashboard: ReactTestInstance): string[] {
  const summaryCard = dashboard.findAll((node) => String(node.type) === 'card')[0];
  return summaryCard.findAllByType('text')
    .map((node) => node.children.filter((child): child is string => typeof child === 'string').join(''))
    .filter((text) => /(?:kcal| g)$/.test(text));
}

describe('shared nutrition dashboard UI', () => {
  beforeEach(() => {
    getDailyMealsMock.mockReset();
    useMealDiaryStore.getState().clear();
    useMealDiaryStore.getState().setSelectedDate(getLocalLogDate());
  });

  afterEach(async () => {
    await act(async () => {
      rendererInstances.splice(0).forEach((renderer) => renderer.unmount());
    });
  });

  it('shows identical refreshed totals in Home and Nutrition and switches both to the selected date', async () => {
    const today = getLocalLogDate();
    const tomorrow = shiftLocalLogDate(today, 1);
    const records: Record<string, MealLogRow[]> = {
      [today]: [meal(today, 120)],
      [tomorrow]: [meal(tomorrow, 245, 'lunch')],
    };
    getDailyMealsMock.mockImplementation(async (date: string) => records[date] ?? []);

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(
        React.Fragment,
        null,
        React.createElement(HomeScreen),
        React.createElement(NutritionScreen),
      ));
    });
    rendererInstances.push(renderer);

    const dashboards = renderer.root.findAllByType(
      (await import('@/features/nutrition/DailyNutritionDashboard')).DailyNutritionDashboard,
    );
    expect(dashboards.map((dashboard) => dashboard.props.variant)).toEqual(['compact', 'full']);
    expect(getDailyMealsMock).toHaveBeenCalledTimes(1);
    expect(displayedTotals(dashboards[0])).toEqual(['120 kcal', '10 g', '20 g', '4 g', '5 g']);
    expect(displayedTotals(dashboards[0])).toEqual(displayedTotals(dashboards[1]));
    const visibleLabels = renderer.root.findAllByType('text')
      .map((node) => node.children.filter((child): child is string => typeof child === 'string').join(''));
    expect(visibleLabels).toContain('Preview data');
    expect(visibleLabels).toEqual(expect.arrayContaining(['Breakfast', 'Lunch', 'Dinner', 'Snack']));
    expect(visibleLabels).not.toContain('Lunch · 1:00 PM');
    expect(visibleLabels).not.toContain('Morning snack');

    records[today] = [meal(today, 180)];
    await act(async () => {
      await useMealDiaryStore.getState().load('user-a', today, true);
    });
    expect(displayedTotals(dashboards[0])).toEqual(['180 kcal', '10 g', '20 g', '4 g', '5 g']);
    expect(displayedTotals(dashboards[0])).toEqual(displayedTotals(dashboards[1]));

    const nextDayButton = dashboards[0]
      .findAll((node) => String(node.type) === 'pressable')
      .find((button) => button.props.accessibilityLabel === 'Next day');
    expect(nextDayButton).toBeDefined();
    await act(async () => {
      nextDayButton?.props.onPress();
    });

    expect(useMealDiaryStore.getState().selectedDate).toBe(tomorrow);
    expect(useMealDiaryStore.getState().loadedDate).toBe(tomorrow);
    expect(displayedTotals(dashboards[0])).toEqual(['245 kcal', '10 g', '20 g', '4 g', '5 g']);
    expect(displayedTotals(dashboards[0])).toEqual(displayedTotals(dashboards[1]));
    expect(getDailyMealsMock).toHaveBeenLastCalledWith(tomorrow);
  });

  it.each([
    ['en', ['Breakfast', 'Lunch', 'Dinner', 'Snack'], 'Preview data'],
    ['hi', ['नाश्ता', 'दोपहर का भोजन', 'रात का खाना', 'स्नैक'], 'पूर्वावलोकन डेटा'],
    ['mr', ['नाश्ता', 'दुपारचे जेवण', 'रात्रीचे जेवण', 'खाऊ'], 'पूर्वावलोकन डेटा'],
  ] as const)('uses plain meal category labels for %s', (language, expectedLabels, activityPreview) => {
    const messages = getMessages(language);
    expect(categories.map((category) => messages.foodCatalog[category])).toEqual(expectedLabels);
    expect(messages.activityPreview).toBe(activityPreview);
  });
});
