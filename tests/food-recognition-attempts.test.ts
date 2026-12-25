import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const attemptsMigrationUrl = new URL(
  '../supabase/migrations/20270104000000_recognition_attempts.sql',
  import.meta.url,
);
const edgeUrl = new URL(
  '../supabase/functions/recognize-food/index.ts',
  import.meta.url,
);
const flowUrl = new URL(
  '../src/features/food-recognition/FoodRecognitionFlow.tsx',
  import.meta.url,
);
const serviceUrl = new URL(
  '../src/features/food-recognition/food-recognition-service.ts',
  import.meta.url,
);
const schemaUrl = new URL(
  '../src/features/food-recognition/recognition-schema.ts',
  import.meta.url,
);
const translationsUrl = new URL('../src/i18n/translations.ts', import.meta.url);

const read = (url: URL) => readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
const migrationSql = read(attemptsMigrationUrl);
const edgeSource = read(edgeUrl);
const flowSource = read(flowUrl);
const serviceSource = read(serviceUrl);
const schemaSource = read(schemaUrl);
const translations = read(translationsUrl);

describe('recognition attempt cap migration (static)', () => {
  it('adds a per-plan attempt limit at 3x the scan limit', () => {
    expect(migrationSql).toContain('daily_attempt_limit');
    expect(migrationSql).toContain('daily_attempt_limit = daily_scan_limit * 3');
    expect(migrationSql).toContain('attempt_count smallint not null default 0');
  });

  it('counts attempts on every accepted claim in both claim paths', () => {
    // Both functions must increment attempt_count alongside request_count.
    const increments = migrationSql.match(/attempt_count = v_attempts \+ 1/g) ?? [];
    expect(increments.length).toBe(2);
    // Fresh-row inserts start both counters at 1.
    const inserts = migrationSql.match(/values \(v_user_id, v_usage_date, 1, 1, array\[p_request_id\]\)/g) ?? [];
    expect(inserts.length).toBe(2);
  });

  it('never refunds attempts — release and stale-claim reclaim touch only request_count', () => {
    const releaseStart = migrationSql.indexOf('create or replace function public.release_food_recognition');
    const releaseBody = migrationSql.slice(releaseStart);
    expect(releaseBody).toContain('request_count = greatest(request_count - 1, 0)');
    expect(releaseBody).not.toContain('attempt_count = greatest');
    expect(releaseBody).not.toContain('attempt_count -');
    expect(releaseBody).not.toContain('attempt_count +');
    // The v2 stale-claim reclaim refunds scans only.
    const v2Start = migrationSql.indexOf('create or replace function public.claim_food_recognition_v2(');
    const v2Body = migrationSql.slice(v2Start);
    const reclaim = v2Body.slice(
      v2Body.indexOf('Stale in-progress row'),
      v2Body.indexOf('select usage.request_count'),
    );
    expect(reclaim).toContain('request_count = greatest(request_count - 1, 0)');
    expect(reclaim).not.toContain('attempt_count =');
    expect(reclaim).not.toContain('attempt_count +');
  });

  it('returns a distinct attempt_limit status instead of conflating it with the scan limit', () => {
    expect(migrationSql).toContain('"attempt_limit"');
    expect(migrationSql).toContain("return 'attempt_limit'");
    // Scan exhaustion is still reported as 'limit'.
    expect(migrationSql).toContain('v_count >= v_scan_limit');
    expect(migrationSql).toContain('v_attempts >= v_attempt_limit');
  });

  it('resolves plan limits before the usage SELECT so FOUND is not clobbered', () => {
    // Regression guard for the earlier unlimited-scan bug: a SELECT INTO
    // between the usage SELECT ... FOR UPDATE and its FOUND check overwrites
    // FOUND. Both claim functions must look up plan_limits first.
    for (const fn of ['claim_food_recognition(', 'claim_food_recognition_v2(']) {
      const start = migrationSql.indexOf(`create or replace function public.${fn}`);
      const end = migrationSql.indexOf('$$;', start);
      const body = migrationSql.slice(start, end);
      const limitsIndex = body.indexOf('into v_scan_limit, v_attempt_limit');
      const usageSelect = body.indexOf('for update');
      expect(limitsIndex).toBeGreaterThan(-1);
      expect(usageSelect).toBeGreaterThan(-1);
      expect(limitsIndex).toBeLessThan(usageSelect);
    }
  });
});

describe('recognition edge function attempt handling (static)', () => {
  it('maps attempt_limit to a dedicated 429 code on both claim paths', () => {
    const occurrences = edgeSource.match(/'ATTEMPT_LIMIT'/g) ?? [];
    // Error code union member + two throw sites.
    expect(occurrences.length).toBeGreaterThanOrEqual(3);
    expect(edgeSource).toContain("claimStatus === 'attempt_limit'");
    expect(edgeSource).toContain("claim.status === 'attempt_limit'");
  });

  it('returns an empty item list for no-food-found and releases the scan claim', () => {
    expect(edgeSource).toContain('recognizedItems.length === 0');
    expect(edgeSource).toContain("trackUsage('completed', 'no_food_found'");
    const emptyIndex = edgeSource.indexOf('recognizedItems.length === 0');
    const releaseIndex = edgeSource.indexOf('releaseRecognitionClaim(serviceClient', emptyIndex);
    expect(releaseIndex).toBeGreaterThan(emptyIndex);
    expect(edgeSource).toContain('return jsonResponse({ items: [] }, 200)');
  });

  it('strips code fences before parsing model JSON', () => {
    expect(edgeSource).toContain('stripCodeFences');
    expect(edgeSource).toContain('JSON.parse(stripCodeFences(rawOutput))');
  });
});

describe('recognition schema tolerance (static)', () => {
  it('allows empty item arrays and caps at 8', () => {
    expect(schemaSource).toContain('minItems: 0');
    expect(schemaSource).toContain('maxItems: 8');
    expect(schemaSource).toContain('value.items.slice(0, 8)');
  });

  it('skips invalid items instead of failing the whole response', () => {
    expect(schemaSource).toContain('assertRequiredKeys');
    const parserStart = schemaSource.indexOf('export function parseRecognitionModelOutput');
    const parserBody = schemaSource.slice(parserStart);
    expect(parserBody).toContain('try {');
    expect(parserBody).toContain('items.push(parseRecognitionItem(entry))');
  });
});

describe('client handling of attempt limit and no-food-found', () => {
  it('surfaces ATTEMPT_LIMIT as a distinct client error code', () => {
    expect(serviceSource).toContain("'ATTEMPT_LIMIT'");
    expect(flowSource).toContain("error.code === 'ATTEMPT_LIMIT'");
    expect(flowSource).toContain('messages.attemptLimit');
  });

  it('shows a dedicated no-food-found message, not a failure', () => {
    expect(flowSource).toContain('noFoodFound');
    expect(flowSource).toContain('messages.noFoodFound');
    expect(flowSource).toContain('response.items.length === 0');
  });

  it('keeps attemptLimit and noFoodFound strings in all three locales', () => {
    const attemptLimitCount = translations.match(/attemptLimit:/g) ?? [];
    const noFoodFoundCount = translations.match(/noFoodFound:/g) ?? [];
    expect(attemptLimitCount).toHaveLength(3);
    expect(noFoodFoundCount).toHaveLength(3);
  });
});
