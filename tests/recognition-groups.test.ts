import { describe, expect, it } from 'vitest';

import {
  choiceBlocksItem,
  detectCompositeGroups,
  groupRoleForIndex,
  impliedChoiceForRole,
} from '@/features/food-recognition/recognition-groups';
import type { FoodCategory, IngredientEvidence } from '@/features/food-recognition/recognition-schema';

type GroupableItem = {
  candidateName: string;
  category: FoodCategory;
  ingredientCandidates: { name: string; evidence: IngredientEvidence }[];
};

function item(
  candidateName: string,
  category: FoodCategory,
  ingredientNames: string[] = [],
): GroupableItem {
  return {
    candidateName,
    category,
    ingredientCandidates: ingredientNames.map((name) => ({
      name,
      evidence: 'visually_identified' as const,
    })),
  };
}

const thaliComposite = item('Thali', 'prepared_dish', [
  'Whole wheat roti',
  'Yellow dal',
  'Mixed vegetables',
  'Steamed rice',
  'Yogurt raita',
  'Fried papad',
  'Green salad',
]);

const thaliComponents = [
  item('Roti', 'grain', ['Wheat flour']),
  item('Dal', 'legume', ['Lentils']),
  item('Vegetable Curry', 'prepared_dish', ['Mixed vegetables']),
  item('Rice', 'grain', ['Rice grains']),
  item('Raita', 'dairy', ['Yogurt']),
];

describe('composite meal grouping', () => {
  it('detects a thali composite alongside its individually visible component items', () => {
    const items = [...thaliComponents, thaliComposite];
    const groups = detectCompositeGroups(items);

    expect(groups).toHaveLength(1);
    expect(groups[0].compositeIndex).toBe(items.length - 1);
    expect(groups[0].componentIndexes).toEqual([0, 1, 2, 3, 4]);
  });

  it('detects the composite regardless of its position in the item list', () => {
    const items = [thaliComposite, ...thaliComponents];
    const groups = detectCompositeGroups(items);

    expect(groups).toHaveLength(1);
    expect(groups[0].compositeIndex).toBe(0);
    expect(groups[0].componentIndexes).toEqual([1, 2, 3, 4, 5]);
  });

  it('does not group a standalone prepared dish that has no matching components', () => {
    const items = [
      item('Paneer Butter Masala', 'prepared_dish', ['Paneer', 'Tomato', 'Cream', 'Butter', 'Spices']),
      item('Rice', 'grain', ['Rice grains']),
      item('Roti', 'grain', ['Wheat flour']),
    ];

    expect(detectCompositeGroups(items)).toEqual([]);
  });

  it('does not group when fewer than two components match the composite', () => {
    const items = [
      item('Dal', 'legume', ['Lentils']),
      thaliComposite,
    ];

    expect(detectCompositeGroups(items)).toEqual([]);
  });

  it('does not group a real dish whose few matching ingredients are coincidental', () => {
    const biryani = item('Chicken Biryani', 'prepared_dish', [
      'Basmati rice',
      'Chicken',
      'Onion',
      'Tomato',
      'Yogurt',
      'Spices',
      'Saffron',
      'Ghee',
    ]);
    const items = [
      biryani,
      item('Rice', 'grain', ['Rice grains']),
      item('Chicken Curry', 'prepared_dish', ['Chicken']),
      item('Naan', 'grain', ['Maida']),
    ];

    expect(detectCompositeGroups(items)).toEqual([]);
  });

  it('keeps components that share the same catalogue match as separate group members', () => {
    const items = [
      item('Dal', 'legume', ['Lentils']),
      item('Dal Tadka', 'legume', ['Lentils', 'Mustard seeds']),
      item('Roti', 'grain', ['Wheat flour']),
      item('Thali', 'prepared_dish', ['Yellow dal', 'Wheat roti', 'Lentil curry']),
    ];
    const groups = detectCompositeGroups(items);

    expect(groups).toHaveLength(1);
    expect(groups[0].componentIndexes).toEqual([0, 1, 2]);
  });
});

describe('composite logging representation', () => {
  const groups = detectCompositeGroups([...thaliComponents, thaliComposite]);
  const compositeIndex = groups[0].compositeIndex;

  it('marks the composite and each component with their group role', () => {
    expect(groupRoleForIndex(groups, compositeIndex)).toEqual({
      group: groups[0],
      role: 'composite',
    });
    expect(groupRoleForIndex(groups, 0)?.role).toBe('component');
    expect(groupRoleForIndex(groups, 4)?.role).toBe('component');
  });

  it('lets the user log the composite without its components', () => {
    const choice = impliedChoiceForRole('composite');

    expect(choice).toBe('composite');
    expect(choiceBlocksItem(choice, 'composite')).toBe(false);
    expect(choiceBlocksItem(choice, 'component')).toBe(true);
  });

  it('lets the user log components without the composite', () => {
    const choice = impliedChoiceForRole('component');

    expect(choice).toBe('components');
    expect(choiceBlocksItem(choice, 'component')).toBe(false);
    expect(choiceBlocksItem(choice, 'composite')).toBe(true);
  });

  it('blocks a parent-and-child double count once a representation is chosen', () => {
    const compositeRole = groupRoleForIndex(groups, compositeIndex);
    const componentRole = groupRoleForIndex(groups, 0);
    expect(compositeRole && componentRole).toBeTruthy();

    const compositeChoice = impliedChoiceForRole(compositeRole!.role);
    expect(choiceBlocksItem(compositeChoice, componentRole!.role)).toBe(true);

    const componentChoice = impliedChoiceForRole(componentRole!.role);
    expect(choiceBlocksItem(componentChoice, compositeRole!.role)).toBe(true);
  });

  it('does not block anything before the user picks a representation', () => {
    expect(choiceBlocksItem(undefined, 'composite')).toBe(false);
    expect(choiceBlocksItem(undefined, 'component')).toBe(false);
  });
});
