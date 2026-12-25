import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  estimateRecognitionRequestBodyBytes,
  getBase64ByteLength,
  MAX_RECOGNITION_IMAGE_BYTES,
  MAX_RECOGNITION_REQUEST_BODY_BYTES,
  MAX_SOURCE_IMAGE_BYTES,
  validateImageAssetMetadata,
  validateJpegBase64,
} from '@/features/food-recognition/image-validation';
import {
  parseRecognitionApiResponse,
  parseRecognitionModelOutput,
  parseRecognitionRequest,
  RecognitionSchemaError,
  stripCodeFences,
  type RecognitionItem,
} from '@/features/food-recognition/recognition-schema';
import { FoodRecognitionError, recognizeFoods } from '@/features/food-recognition/food-recognition-service';

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({ functions: { invoke: invokeMock } }),
}));

const validItem: RecognitionItem = {
  candidateName: 'Dal',
  category: 'legume',
  ingredientCandidates: [
    { name: 'Lentils', evidence: 'visually_identified' },
    { name: 'Ghee', evidence: 'inferred' },
  ],
  preparationMethod: 'Cooked',
  portionRange: { minGrams: 120, maxGrams: 180 },
  confidence: 0.72,
  missingInformation: ['Exact recipe is not visible'],
  clarificationQuestions: ['Was ghee added?'],
  recognitionWarnings: ['Mixed dish'],
};

const catalogueCandidate = {
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'dal-lentil-curry',
  category: 'legume',
  preparation_state: 'prepared',
  dietary_classification: 'vegetarian',
  display_name: 'Dal',
  name_en: 'Dal',
  name_hi: 'दाल',
  name_mr: null,
};

describe('food recognition image validation', () => {
  it('accepts supported, bounded local image metadata and rejects invalid assets', () => {
    expect(validateImageAssetMetadata({
      uri: 'file:///meal.jpg',
      mimeType: 'image/jpeg',
      fileSize: 1024,
      width: 1200,
      height: 800,
    })).toBeNull();
    expect(validateImageAssetMetadata({
      uri: '',
      mimeType: 'image/jpeg',
      fileSize: 1024,
      width: 1200,
      height: 800,
    })).toBe('invalid');
    expect(validateImageAssetMetadata({
      uri: 'file:///meal.gif',
      mimeType: 'image/gif',
      fileSize: 1024,
      width: 1200,
      height: 800,
    })).toBe('unsupported');
    expect(validateImageAssetMetadata({
      uri: 'file:///large.jpg',
      mimeType: 'image/jpeg',
      fileSize: MAX_SOURCE_IMAGE_BYTES + 1,
      width: 1200,
      height: 800,
    })).toBe('too_large');
  });

  it('checks JPEG base64 format and the exact binary size limit', () => {
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
    expect(validateJpegBase64(validJpeg)).toBeNull();
    expect(getBase64ByteLength(validJpeg)).toBe(4);
    expect(validateJpegBase64('bm90LWEtanBlZw==')).toBe('invalid');

    const oversizedJpeg = Buffer.alloc(MAX_RECOGNITION_IMAGE_BYTES + 1);
    oversizedJpeg.set([0xff, 0xd8, 0xff]);
    expect(validateJpegBase64(oversizedJpeg.toString('base64'))).toBe('too_large');
  });

  it('accepts an image at the exact decoded-size limit', () => {
    const exactJpeg = Buffer.alloc(MAX_RECOGNITION_IMAGE_BYTES);
    exactJpeg.set([0xff, 0xd8, 0xff]);
    expect(validateJpegBase64(exactJpeg.toString('base64'))).toBeNull();
  });

  it('accounts for base64 expansion and JSON overhead in the size limit', () => {
    // A decoded image at the cap must still produce an encoded body below the
    // gateway-safe bound — this is the invariant that prevents the upload hang.
    const atCap = Buffer.alloc(MAX_RECOGNITION_IMAGE_BYTES);
    atCap.set([0xff, 0xd8, 0xff]);
    const atCapB64 = atCap.toString('base64');
    expect(estimateRecognitionRequestBodyBytes(atCapB64)).toBeLessThanOrEqual(
      MAX_RECOGNITION_REQUEST_BODY_BYTES,
    );
    expect(validateJpegBase64(atCapB64)).toBeNull();

    // The estimate must track the real encoded length plus fixed overhead.
    const small = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
    expect(estimateRecognitionRequestBodyBytes(small)).toBe(small.length + 512);
  });
});

describe('recognition response schema', () => {
  it('parses uncertain items and keeps visually identified, inferred and unknown data distinct', () => {
    expect(parseRecognitionModelOutput({ items: [validItem] })).toEqual([validItem]);
    expect(parseRecognitionModelOutput({
      items: [{ ...validItem, portionRange: null }],
    })[0].portionRange).toBeNull();
  });

  it('treats an empty item list as "no food found", not an error', () => {
    expect(parseRecognitionModelOutput({ items: [] })).toEqual([]);
    expect(parseRecognitionApiResponse({ items: [] }).items).toEqual([]);
  });

  it('tolerates extra keys, skips invalid items and caps at 8', () => {
    // Extra keys at every level are ignored rather than failing the response.
    const withExtras = {
      ...validItem,
      modelMetadata: { foo: 'bar' },
      ingredientCandidates: [
        { name: 'Lentils', evidence: 'visually_identified', extra: 1 },
        { name: 'Ghee', evidence: 'inferred' },
      ],
      portionRange: { minGrams: 120, maxGrams: 180, unit: 'g' },
    };
    expect(parseRecognitionModelOutput({ items: [withExtras], traceId: 'abc' })[0])
      .toMatchObject({ candidateName: 'Dal' });

    // One malformed item is skipped; valid siblings survive.
    const mixed = parseRecognitionModelOutput({
      items: [validItem, { bogus: true }, { ...validItem, confidence: 2 }],
    });
    expect(mixed).toHaveLength(1);
    expect(mixed[0].candidateName).toBe('Dal');

    // More than 8 items is capped, not rejected.
    const nine = parseRecognitionModelOutput({
      items: Array.from({ length: 9 }, (_, i) => ({ ...validItem, candidateName: `Food ${i}` })),
    });
    expect(nine).toHaveLength(8);
  });

  it('rejects malformed, out-of-range and wrong-shaped model output', () => {
    expect(() => parseRecognitionModelOutput(null)).toThrow(RecognitionSchemaError);
    expect(() => parseRecognitionModelOutput({ items: 'nope' })).toThrow(RecognitionSchemaError);
    expect(() => parseRecognitionModelOutput({})).toThrow(RecognitionSchemaError);
    // A wholly invalid item list degrades to empty, not a thrown error.
    expect(parseRecognitionModelOutput({ items: [{ bogus: true }] })).toEqual([]);
  });

  it('strips markdown code fences around JSON output', () => {
    expect(stripCodeFences('```json\n{"items": []}\n```')).toBe('{"items": []}');
    expect(stripCodeFences('```\n{"items": []}\n```')).toBe('{"items": []}');
    expect(stripCodeFences('{"items": []}')).toBe('{"items": []}');
    expect(stripCodeFences('  {"items": []}  ')).toBe('{"items": []}');
  });

  it('requires consent, adult confirmation and a bounded JPEG in backend requests', () => {
    const request = {
      requestId: randomUUID(),
      imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64'),
      language: 'mr',
      privacyConsent: true,
      adultConfirmed: true,
    };
    expect(parseRecognitionRequest(request)).toMatchObject({ language: 'mr', privacyConsent: true });
    expect(() => parseRecognitionRequest({ ...request, privacyConsent: false })).toThrow(RecognitionSchemaError);
    expect(() => parseRecognitionRequest({ ...request, adultConfirmed: false })).toThrow(RecognitionSchemaError);
    expect(() => parseRecognitionRequest({ ...request, imageBase64: 'invalid' })).toThrow(RecognitionSchemaError);
  });

  it('validates catalogue matches and allows unavailable translated names', () => {
    expect(parseRecognitionApiResponse({
      items: [{ ...validItem, catalogueMatches: [catalogueCandidate] }],
    }).items[0].catalogueMatches[0].name_mr).toBeNull();
    expect(() => parseRecognitionApiResponse({
      items: [{ ...validItem, catalogueMatches: [{ ...catalogueCandidate, category: 'unknown' }] }],
    })).toThrow(RecognitionSchemaError);
  });
});

describe('food recognition service', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('does not send an image without consent or adult confirmation', async () => {
    const imageBase64 = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
    await expect(recognizeFoods({
      requestId: randomUUID(),
      imageBase64,
      language: 'en',
      privacyConsent: false,
      adultConfirmed: true,
    })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('reuses the photo request ID for retries so the backend can deduplicate them', async () => {
    const requestId = randomUUID();
    const imageBase64 = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
    invokeMock.mockResolvedValue({
      data: { items: [{ ...validItem, catalogueMatches: [catalogueCandidate] }] },
      error: null,
    });
    const input = {
      requestId,
      imageBase64,
      language: 'en' as const,
      privacyConsent: true,
      adultConfirmed: true,
    };

    await recognizeFoods(input);
    await recognizeFoods(input);

    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock.mock.calls.map((call) => call[1].body.requestId)).toEqual([requestId, requestId]);
  });

  it('surfaces the database-enforced daily limit instead of treating it as success', async () => {
    const response = new Response(JSON.stringify({
      error: { code: 'DAILY_LIMIT', message: 'Daily limit reached.' },
    }), { status: 429, headers: { 'Content-Type': 'application/json' } });
    invokeMock.mockResolvedValue({ data: null, error: { context: response } });

    await expect(recognizeFoods({
      requestId: randomUUID(),
      imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64'),
      language: 'en',
      privacyConsent: true,
      adultConfirmed: true,
    })).rejects.toBeInstanceOf(FoodRecognitionError);
    await expect(recognizeFoods({
      requestId: randomUUID(),
      imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64'),
      language: 'en',
      privacyConsent: true,
      adultConfirmed: true,
    })).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
  });
});
