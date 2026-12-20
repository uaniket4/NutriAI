import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodRecognitionFlow } from '@/features/food-recognition/FoodRecognitionFlow';

const {
  addMealItemMock,
  launchCameraMock,
  openURLMock,
  recognizeFoodsMock,
  searchFoodCatalogMock,
} = vi.hoisted(() => ({
  addMealItemMock: vi.fn(),
  launchCameraMock: vi.fn(),
  openURLMock: vi.fn(),
  recognizeFoodsMock: vi.fn(),
  searchFoodCatalogMock: vi.fn(),
}));

vi.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}));

vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: launchCameraMock,
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('expo-linking', () => ({
  openURL: openURLMock,
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      resize: vi.fn().mockReturnThis(),
      renderAsync: async () => ({
        saveAsync: async () => ({ uri: 'file:///meal.jpg', base64: '/9j/AA==' }),
      }),
    }),
  },
}));

vi.mock('react-native', async () => {
  const ReactModule = await import('react');
  const element = (type: string) => function NativeElement({
    children,
    ...props
  }: { children?: React.ReactNode; [key: string]: unknown }) {
    return ReactModule.createElement(type, props, children);
  };
  return {
    ActivityIndicator: element('activity-indicator'),
    Image: element('image'),
    Pressable: element('pressable'),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    TextInput: element('input'),
    View: element('view'),
  };
});

vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return { Camera: Icon, Check: Icon, ImagePlus: Icon, Search: Icon, Trash2: Icon, X: Icon };
});

vi.mock('@/components/ui', async () => {
  const ReactModule = await import('react');
  const element = (type: string) => function UIElement({
    children,
    title,
    ...props
  }: { children?: React.ReactNode; title?: string; [key: string]: unknown }) {
    return ReactModule.createElement(type, { ...props, title }, children ?? title);
  };
  return {
    AppText: element('text'),
    Button: element('button'),
    Card: element('card'),
    ScalePressable: element('pressable'),
  };
});

vi.mock('@/features/food-catalog/food-catalog-service', () => ({
  searchFoodCatalog: searchFoodCatalogMock,
}));

vi.mock('@/features/meals/meal-service', () => ({
  addMealItem: addMealItemMock,
}));

vi.mock('@/features/food-recognition/food-recognition-service', () => ({
  FoodRecognitionError: class FoodRecognitionError extends Error {
    constructor(message: string, readonly code: string) {
      super(message);
    }
  },
  recognizeFoods: recognizeFoodsMock,
}));

vi.mock('@/theme/use-theme', () => ({
  useTheme: () => ({
    accent: '#14251F',
    accentSoft: '#E8F0E4',
    border: '#E5E8E1',
    muted: '#7A877E',
    surface: '#FFFFFF',
    text: '#203027',
  }),
}));

const catalogueFood = {
  id: '00000000-0000-4000-8000-000000000010',
  slug: 'dal-lentil-curry',
  category: 'legume',
  preparation_state: 'prepared',
  dietary_classification: 'vegetarian',
  display_name: 'Dal',
  name_en: 'Dal',
  name_hi: 'दाल',
  name_mr: 'डाळ',
};

const correctedFood = {
  id: '00000000-0000-4000-8000-000000000011',
  slug: 'palak-paneer',
  category: 'prepared_dish',
  preparation_state: 'prepared',
  dietary_classification: 'vegetarian',
  display_name: 'Palak paneer',
  name_en: 'Palak paneer',
  name_hi: 'पालक पनीर',
  name_mr: 'पालक पनीर',
};

const rendererInstances: ReactTestRenderer[] = [];

function findButton(renderer: ReactTestRenderer, title: string) {
  return renderer.root.findAll((node) => String(node.type) === 'button' && node.props.title === title)[0];
}

function flushPendingUpdates() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('food recognition review flow', () => {
  beforeEach(() => {
    addMealItemMock.mockReset();
    recognizeFoodsMock.mockReset();
    searchFoodCatalogMock.mockReset();
    openURLMock.mockReset().mockResolvedValue(true);
    launchCameraMock.mockReset().mockResolvedValue({
      canceled: false,
      assets: [{
        uri: 'file:///original.jpg',
        width: 1200,
        height: 900,
        mimeType: 'image/jpeg',
        fileSize: 4000,
      }],
    });
    recognizeFoodsMock.mockResolvedValue({
      items: [{
        candidateName: 'Dal',
        category: 'legume',
        ingredientCandidates: [],
        preparationMethod: null,
        portionRange: { minGrams: 100, maxGrams: 180 },
        confidence: 0.6,
        missingInformation: [],
        clarificationQuestions: [],
        recognitionWarnings: [],
        catalogueMatches: [catalogueFood],
      }],
    });
    searchFoodCatalogMock.mockResolvedValue([correctedFood]);
  });

  afterEach(async () => {
    await act(async () => {
      rendererInstances.splice(0).forEach((renderer) => renderer.unmount());
    });
  });

  it('requires both consent checks and keeps model suggestions out of meal persistence', async () => {
    const onUseFood = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(FoodRecognitionFlow, {
        language: 'en',
        visible: true,
        onUseFood,
      }));
    });
    rendererInstances.push(renderer);

    await act(async () => {
      findButton(renderer, 'Take a photo').props.onPress();
      await flushPendingUpdates();
    });

    const identifyButton = findButton(renderer, 'Identify foods');
    expect(identifyButton.props.disabled).toBe(true);
    expect(recognizeFoodsMock).not.toHaveBeenCalled();

    let checks = renderer.root.findAll((node) => (
      String(node.type) === 'pressable' && node.props.accessibilityRole === 'checkbox'
    ));
    await act(async () => {
      checks[0].props.onPress();
    });
    expect(findButton(renderer, 'Identify foods').props.disabled).toBe(true);

    checks = renderer.root.findAll((node) => (
      String(node.type) === 'pressable' && node.props.accessibilityRole === 'checkbox'
    ));
    await act(async () => {
      checks[1].props.onPress();
    });
    expect(findButton(renderer, 'Identify foods').props.disabled).toBe(false);

    await act(async () => {
      findButton(renderer, 'Identify foods').props.onPress();
      await flushPendingUpdates();
    });
    expect(recognizeFoodsMock).toHaveBeenCalledOnce();
    expect(addMealItemMock).not.toHaveBeenCalled();
    expect(onUseFood).not.toHaveBeenCalled();

    const foodNameInput = renderer.root.findAll((node) => (
      String(node.type) === 'input' && node.props.accessibilityLabel === 'Food name'
    ))[0];
    await act(async () => {
      foodNameInput.props.onChangeText('Palak paneer');
    });
    const searchMatches = renderer.root.findAll((node) => (
      String(node.type) === 'pressable' && node.props.accessibilityLabel === 'Search catalogue matches'
    ))[0];
    await act(async () => {
      searchMatches.props.onPress();
      await flushPendingUpdates();
    });
    expect(searchFoodCatalogMock).toHaveBeenCalledWith({
      query: 'Palak paneer',
      language: 'en',
      limit: 5,
      offset: 0,
    });

    const catalogueChoice = renderer.root.findAll((node) => (
      String(node.type) === 'pressable' && node.props.accessibilityRole === 'radio'
    ))[0];
    await act(async () => {
      catalogueChoice.props.onPress();
    });
    const portionInput = renderer.root.findAll((node) => (
      String(node.type) === 'input' && node.props.accessibilityLabel === 'Your portion in grams'
    ))[0];
    await act(async () => {
      portionInput.props.onChangeText('260');
    });
    await act(async () => {
      findButton(renderer, 'Review nutrition and quantity').props.onPress();
    });

    expect(onUseFood).toHaveBeenCalledWith(correctedFood, 260);
    expect(addMealItemMock).not.toHaveBeenCalled();
  });

  it('shows an explicit error when provider terms cannot be opened', async () => {
    openURLMock.mockRejectedValue(new Error('No browser available'));
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(React.createElement(FoodRecognitionFlow, {
        language: 'en',
        visible: true,
        onUseFood: vi.fn(),
      }));
    });
    rendererInstances.push(renderer);

    await act(async () => {
      renderer.root.findAll((node) => (
        String(node.type) === 'pressable' && node.props.accessibilityRole === 'link'
      ))[0].props.onPress();
      await flushPendingUpdates();
    });

    expect(openURLMock).toHaveBeenCalledWith(
      'https://developers.cloudflare.com/workers-ai/platform/data-usage/',
    );
    expect(renderer.root.findAll((node) => (
      String(node.type) === 'text' && node.children.includes('Could not open the provider information. Check your internet connection.')
    ))).toHaveLength(1);
  });
});
