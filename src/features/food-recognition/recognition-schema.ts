import { getBase64ByteLength, validateJpegBase64 } from './image-validation.ts';

export const FOOD_CATEGORIES = [
  'grain',
  'legume',
  'dairy',
  'vegetable',
  'snack',
  'prepared_dish',
  'meat',
  'other',
] as const;

export type FoodCategory = (typeof FOOD_CATEGORIES)[number];
export type FoodLanguage = 'en' | 'hi' | 'mr';
export type IngredientEvidence = 'visually_identified' | 'inferred' | 'uncertain';
export type FoodPreparationState = 'raw' | 'cooked' | 'prepared' | 'fried' | 'baked';
export type DietaryClassification = 'vegetarian' | 'vegan' | 'eggetarian' | 'non_vegetarian' | 'unknown';

export type PortionRange = {
  minGrams: number;
  maxGrams: number;
};

export type RecognitionIngredient = {
  name: string;
  evidence: IngredientEvidence;
};

export type RecognitionItem = {
  candidateName: string;
  category: FoodCategory;
  ingredientCandidates: RecognitionIngredient[];
  preparationMethod: string | null;
  portionRange: PortionRange | null;
  confidence: number;
  missingInformation: string[];
  clarificationQuestions: string[];
  recognitionWarnings: string[];
};

export type CatalogueFoodCandidate = {
  id: string;
  slug: string;
  category: FoodCategory;
  preparation_state: FoodPreparationState;
  dietary_classification: DietaryClassification;
  display_name: string;
  name_en: string | null;
  name_hi: string | null;
  name_mr: string | null;
};

export type RecognitionReviewItem = RecognitionItem & {
  catalogueMatches: CatalogueFoodCandidate[];
};

export type RecognitionApiResponse = {
  items: RecognitionReviewItem[];
};

export type RecognitionRequest = {
  requestId: string;
  imageBase64: string;
  language: FoodLanguage;
  privacyConsent: true;
  adultConfirmed: true;
};

export class RecognitionSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecognitionSchemaError';
  }
}

export const RECOGNITION_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      minItems: 0,
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          candidateName: { type: 'string' },
          category: { type: 'string', enum: FOOD_CATEGORIES },
          ingredientCandidates: {
            type: 'array',
            maxItems: 12,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                evidence: {
                  type: 'string',
                  enum: ['visually_identified', 'inferred', 'uncertain'],
                },
              },
              required: ['name', 'evidence'],
            },
          },
          preparationMethod: { type: 'string', nullable: true },
          portionRange: {
            type: 'object',
            nullable: true,
            properties: {
              minGrams: { type: 'number' },
              maxGrams: { type: 'number' },
            },
            required: ['minGrams', 'maxGrams'],
          },
          confidence: { type: 'number' },
          missingInformation: {
            type: 'array',
            maxItems: 8,
            items: { type: 'string' },
          },
          clarificationQuestions: {
            type: 'array',
            maxItems: 5,
            items: { type: 'string' },
          },
          recognitionWarnings: {
            type: 'array',
            maxItems: 8,
            items: { type: 'string' },
          },
        },
        required: [
          'candidateName',
          'category',
          'ingredientCandidates',
          'preparationMethod',
          'portionRange',
          'confidence',
          'missingInformation',
          'clarificationQuestions',
          'recognitionWarnings',
        ],
      },
    },
  },
  required: ['items'],
} as const;

const itemKeys = [
  'candidateName',
  'category',
  'ingredientCandidates',
  'preparationMethod',
  'portionRange',
  'confidence',
  'missingInformation',
  'clarificationQuestions',
  'recognitionWarnings',
] as const;

const responseKeys = ['items'] as const;
const requestKeys = ['requestId', 'imageBase64', 'language', 'privacyConsent', 'adultConfirmed'] as const;
const catalogueKeys = [
  'id',
  'slug',
  'category',
  'preparation_state',
  'dietary_classification',
  'display_name',
  'name_en',
  'name_hi',
  'name_mr',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertExactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  if (Object.keys(value).length !== keys.length || keys.some((key) => !(key in value))) {
    throw new RecognitionSchemaError(`${label} has missing or unexpected fields.`);
  }
}

// Model output is tolerated loosely: required fields must exist but extra
// keys the model invents are ignored rather than failing the whole response.
function assertRequiredKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  if (keys.some((key) => !(key in value))) {
    throw new RecognitionSchemaError(`${label} is missing required fields.`);
  }
}

function parseBoundedString(value: unknown, label: string, maximumLength: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximumLength) {
    throw new RecognitionSchemaError(`${label} must be a non-empty string of at most ${maximumLength} characters.`);
  }
  return value.trim();
}

function parseStringList(value: unknown, label: string, maxItems: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new RecognitionSchemaError(`${label} must contain at most ${maxItems} entries.`);
  }
  return value.map((entry, index) => parseBoundedString(entry, `${label}[${index}]`, 180));
}

function parseRecognitionItem(value: unknown): RecognitionItem {
  if (!isRecord(value)) throw new RecognitionSchemaError('Each recognition item must be an object.');
  assertRequiredKeys(value, itemKeys, 'Recognition item');

  const category = value.category;
  const parsedCategory = typeof category === 'string'
    ? FOOD_CATEGORIES.find((candidate) => candidate === category)
    : undefined;
  if (!parsedCategory) {
    throw new RecognitionSchemaError('Food category is unsupported.');
  }

  if (!Array.isArray(value.ingredientCandidates) || value.ingredientCandidates.length > 12) {
    throw new RecognitionSchemaError('Ingredient candidates are invalid.');
  }
  const ingredientCandidates = value.ingredientCandidates.map((entry) => {
    if (!isRecord(entry)) throw new RecognitionSchemaError('Ingredient candidate must be an object.');
    assertRequiredKeys(entry, ['name', 'evidence'], 'Ingredient candidate');
    if (
      entry.evidence !== 'visually_identified'
      && entry.evidence !== 'inferred'
      && entry.evidence !== 'uncertain'
    ) {
      throw new RecognitionSchemaError('Ingredient evidence type is unsupported.');
    }
    const evidence: IngredientEvidence = entry.evidence;
    return {
      name: parseBoundedString(entry.name, 'Ingredient name', 100),
      evidence,
    };
  });

  let preparationMethod: string | null;
  if (value.preparationMethod === null) {
    preparationMethod = null;
  } else {
    preparationMethod = parseBoundedString(value.preparationMethod, 'Preparation method', 120);
  }

  let portionRange: PortionRange | null;
  if (value.portionRange === null) {
    portionRange = null;
  } else {
    if (!isRecord(value.portionRange)) {
      throw new RecognitionSchemaError('Portion range must be an object or null.');
    }
    assertRequiredKeys(value.portionRange, ['minGrams', 'maxGrams'], 'Portion range');
    const minGrams = value.portionRange.minGrams;
    const maxGrams = value.portionRange.maxGrams;
    if (
      typeof minGrams !== 'number'
      || typeof maxGrams !== 'number'
      || !Number.isFinite(minGrams)
      || !Number.isFinite(maxGrams)
      || minGrams <= 0
      || maxGrams < minGrams
      || maxGrams > 5000
    ) {
      throw new RecognitionSchemaError('Portion range must be a valid positive gram range.');
    }
    portionRange = { minGrams, maxGrams };
  }

  const confidence = value.confidence;
  if (
    typeof confidence !== 'number'
    || !Number.isFinite(confidence)
    || confidence < 0
    || confidence > 1
  ) {
    throw new RecognitionSchemaError('Confidence must be a number from 0 to 1.');
  }

  return {
    candidateName: parseBoundedString(value.candidateName, 'Candidate name', 120),
    category: parsedCategory,
    ingredientCandidates,
    preparationMethod,
    portionRange,
    confidence,
    missingInformation: parseStringList(value.missingInformation, 'Missing information', 8),
    clarificationQuestions: parseStringList(value.clarificationQuestions, 'Clarification questions', 5),
    recognitionWarnings: parseStringList(value.recognitionWarnings, 'Recognition warnings', 8),
  };
}

export function parseRecognitionModelOutput(value: unknown): RecognitionItem[] {
  if (!isRecord(value)) throw new RecognitionSchemaError('Recognition response must be an object.');
  assertRequiredKeys(value, responseKeys, 'Recognition response');
  if (!Array.isArray(value.items)) {
    throw new RecognitionSchemaError('Recognition response items must be an array.');
  }
  // Tolerate model sloppiness: cap at 8 and silently skip items that fail
  // validation instead of failing the whole plate. An empty result is a
  // legitimate "no food found" outcome, not an error.
  const items: RecognitionItem[] = [];
  for (const entry of value.items.slice(0, 8)) {
    try {
      items.push(parseRecognitionItem(entry));
    } catch {
      // Invalid item — skip it.
    }
  }
  return items;
}

/**
 * Models sometimes wrap JSON in markdown code fences. Strip a single
 * leading/trailing fence (```json ... ```) before parsing.
 */
export function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  return (fenceMatch ? fenceMatch[1] : trimmed).trim();
}

export function parseRecognitionRequest(value: unknown): RecognitionRequest {
  if (!isRecord(value)) throw new RecognitionSchemaError('Request body must be an object.');
  assertExactKeys(value, requestKeys, 'Recognition request');

  const requestId = value.requestId;
  const language = value.language;
  const imageBase64 = value.imageBase64;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new RecognitionSchemaError('Request ID must be a UUID.');
  }
  if (language !== 'en' && language !== 'hi' && language !== 'mr') {
    throw new RecognitionSchemaError('Recognition language is unsupported.');
  }
  if (typeof imageBase64 !== 'string' || validateJpegBase64(imageBase64) !== null) {
    throw new RecognitionSchemaError('Image must be a valid JPEG under the upload size limit.');
  }
  if (value.privacyConsent !== true || value.adultConfirmed !== true) {
    throw new RecognitionSchemaError('Privacy consent and adult confirmation are required.');
  }

  const byteLength = getBase64ByteLength(imageBase64);
  if (byteLength === null || byteLength < 4) {
    throw new RecognitionSchemaError('Image data is invalid.');
  }

  return {
    requestId,
    imageBase64,
    language,
    privacyConsent: true,
    adultConfirmed: true,
  };
}

function parseCatalogueCandidate(value: unknown): CatalogueFoodCandidate {
  if (!isRecord(value)) throw new RecognitionSchemaError('Catalogue candidate must be an object.');
  assertExactKeys(value, catalogueKeys, 'Catalogue candidate');
  const category = typeof value.category === 'string'
    ? FOOD_CATEGORIES.find((candidate) => candidate === value.category)
    : undefined;
  const preparationState = value.preparation_state === 'raw'
    || value.preparation_state === 'cooked'
    || value.preparation_state === 'prepared'
    || value.preparation_state === 'fried'
    || value.preparation_state === 'baked'
    ? value.preparation_state
    : undefined;
  const dietaryClassification = value.dietary_classification === 'vegetarian'
    || value.dietary_classification === 'vegan'
    || value.dietary_classification === 'eggetarian'
    || value.dietary_classification === 'non_vegetarian'
    || value.dietary_classification === 'unknown'
    ? value.dietary_classification
    : undefined;
  const parseNullableName = (name: unknown, label: string) => (
    name === null ? null : parseBoundedString(name, label, 160)
  );
  if (!category || !preparationState || !dietaryClassification) {
    throw new RecognitionSchemaError('Catalogue candidate classification is invalid.');
  }
  return {
    id: parseBoundedString(value.id, 'Catalogue ID', 160),
    slug: parseBoundedString(value.slug, 'Catalogue slug', 160),
    category,
    preparation_state: preparationState,
    dietary_classification: dietaryClassification,
    display_name: parseBoundedString(value.display_name, 'Catalogue display name', 160),
    name_en: parseNullableName(value.name_en, 'English catalogue name'),
    name_hi: parseNullableName(value.name_hi, 'Hindi catalogue name'),
    name_mr: parseNullableName(value.name_mr, 'Marathi catalogue name'),
  };
}

export function parseRecognitionApiResponse(value: unknown): RecognitionApiResponse {
  if (!isRecord(value)) throw new RecognitionSchemaError('Recognition API response must be an object.');
  assertRequiredKeys(value, responseKeys, 'Recognition API response');
  if (!Array.isArray(value.items) || value.items.length > 8) {
    throw new RecognitionSchemaError('Recognition API response contains an invalid number of items.');
  }

  return {
    items: value.items.map((entry) => {
      if (!isRecord(entry) || !Array.isArray(entry.catalogueMatches) || entry.catalogueMatches.length > 5) {
        throw new RecognitionSchemaError('Catalogue matches are invalid.');
      }
      const { catalogueMatches, ...modelItem } = entry;
      return {
        ...parseRecognitionItem(modelItem),
        catalogueMatches: catalogueMatches.map(parseCatalogueCandidate),
      };
    }),
  };
}
