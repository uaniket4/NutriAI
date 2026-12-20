import type { RecognitionItem } from './recognition-schema';

export type CompositeGroup = {
  compositeIndex: number;
  componentIndexes: number[];
};

export type GroupRole = 'composite' | 'component';

export type GroupChoice = 'composite' | 'components';

type GroupableItem = Pick<RecognitionItem, 'candidateName' | 'category' | 'ingredientCandidates'>;

const MIN_COMPONENTS_FOR_GROUP = 2;
const MIN_INGREDIENT_COVERAGE = 0.5;

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function nameTokens(name: string): string[] {
  return normalizeName(name).split(' ').filter((token) => token.length > 0);
}

function tokensMatch(left: string, right: string): boolean {
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  return shorter.length >= 4 && longer.startsWith(shorter);
}

function namesMatch(left: string, right: string): boolean {
  const normalizedLeft = normalizeName(left);
  const normalizedRight = normalizeName(right);
  if (!normalizedLeft || !normalizedRight) return false;
  if (normalizedLeft === normalizedRight) return true;
  if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)) return true;
  const leftTokens = nameTokens(left);
  const rightTokens = nameTokens(right);
  return leftTokens.some((leftToken) =>
    rightTokens.some((rightToken) => tokensMatch(leftToken, rightToken)),
  );
}

function isCompositeCandidate(item: GroupableItem): boolean {
  return item.category === 'prepared_dish' && item.ingredientCandidates.length >= 2;
}

function itemMatchesIngredient(item: GroupableItem, ingredientName: string): boolean {
  return namesMatch(item.candidateName, ingredientName);
}

export function detectCompositeGroups(items: readonly GroupableItem[]): CompositeGroup[] {
  const groups: CompositeGroup[] = [];
  const claimedComponents = new Set<number>();

  items.forEach((item, compositeIndex) => {
    if (!isCompositeCandidate(item)) return;

    const componentIndexes: number[] = [];
    const matchedIngredients = new Set<number>();
    items.forEach((candidate, candidateIndex) => {
      if (candidateIndex === compositeIndex || claimedComponents.has(candidateIndex)) return;
      const matchedIngredientIndexes = item.ingredientCandidates
        .map((ingredient, ingredientIndex) => ({ ingredient, ingredientIndex }))
        .filter(({ ingredient }) => itemMatchesIngredient(candidate, ingredient.name))
        .map(({ ingredientIndex }) => ingredientIndex);
      if (matchedIngredientIndexes.length === 0) return;
      componentIndexes.push(candidateIndex);
      matchedIngredientIndexes.forEach((ingredientIndex) => matchedIngredients.add(ingredientIndex));
    });

    const coverage = matchedIngredients.size / item.ingredientCandidates.length;
    if (
      componentIndexes.length >= MIN_COMPONENTS_FOR_GROUP
      && coverage >= MIN_INGREDIENT_COVERAGE
    ) {
      componentIndexes.forEach((index) => claimedComponents.add(index));
      groups.push({ compositeIndex, componentIndexes });
    }
  });

  return groups;
}

export function groupRoleForIndex(
  groups: readonly CompositeGroup[],
  itemIndex: number,
): { group: CompositeGroup; role: GroupRole } | null {
  for (const group of groups) {
    if (group.compositeIndex === itemIndex) return { group, role: 'composite' };
    if (group.componentIndexes.includes(itemIndex)) return { group, role: 'component' };
  }
  return null;
}

export function impliedChoiceForRole(role: GroupRole): GroupChoice {
  return role === 'composite' ? 'composite' : 'components';
}

export function choiceBlocksItem(choice: GroupChoice | undefined, role: GroupRole): boolean {
  return choice !== undefined && choice !== impliedChoiceForRole(role);
}
