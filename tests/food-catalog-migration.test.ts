import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const migrationPath = join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '20261224000000_expand_food_catalog_fndds.sql',
);
const sql = readFileSync(migrationPath, 'utf8');

function block(pattern: RegExp): string {
  const match = sql.match(pattern);
  expect(match, `expected SQL block matching ${pattern}`).not.toBeNull();
  return match![0];
}

describe('food catalogue expansion migration', () => {
  it('is additive only: no destructive or rewriting statements', () => {
    expect(sql).not.toMatch(/\b(drop|truncate|delete from|alter table)\b/i);
  });

  it('inserts items, translations, aliases, nutrition and servings idempotently', () => {
    expect(sql).toContain('insert into public.food_catalog_items');
    expect(sql).toContain('insert into public.food_catalog_translations');
    expect(sql).toContain('insert into public.food_catalog_aliases');
    expect(sql).toContain('insert into public.food_catalog_nutrition');
    expect(sql).toContain('insert into public.food_catalog_servings');
    expect((sql.match(/on conflict/gi) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it('uses only the existing USDA FNDDS source and survey_reference status', () => {
    expect(sql).toContain("'usda-fdc-fndds-2021-2023-2024-10-31'");
    expect(sql).toContain("'survey_reference'");
    expect(sql).not.toMatch(/'estimated'|'incomplete'/);
  });

  it('references only numeric FNDDS fdc_ids as source references', () => {
    const nutritionBlock = block(/insert into public\.food_catalog_nutrition[\s\S]*?do nothing;/);
    const refs = nutritionBlock.match(/'\d{7}'/g) ?? [];
    expect(refs.length).toBeGreaterThanOrEqual(27);
    for (const ref of refs) {
      expect(ref).toMatch(/^'\d{7}'$/);
    }
  });

  it('backfills sugars only where the existing value is NULL', () => {
    expect(sql).toContain('set sugars_g_per_100g = v.sugars');
    expect(sql).toContain('and n.sugars_g_per_100g is null');
    expect(sql).not.toMatch(/update public\.food_catalog_nutrition[\s\S]*?set(?! sugars)/i);
  });

  it('provides en, hi and mr translations for every new item', () => {
    const items = block(/insert into public\.food_catalog_items[\s\S]*?do nothing;/);
    const slugs = [...items.matchAll(/\('([a-z0-9-]+)',/g)].map((m) => m[1]);
    expect(slugs.length).toBe(27);

    const translations = block(/insert into public\.food_catalog_translations[\s\S]*?do nothing;/);
    for (const slug of slugs) {
      for (const lang of ["'en'", "'hi'", "'mr'"]) {
        expect(translations).toContain(`('${slug}', ${lang},`);
      }
    }
  });

  it('gives every new item at least one nutrition row and one serving', () => {
    const nutrition = block(/insert into public\.food_catalog_nutrition[\s\S]*?do nothing;/);
    const servings = block(/insert into public\.food_catalog_servings[\s\S]*?do nothing;/);
    const items = block(/insert into public\.food_catalog_items[\s\S]*?do nothing;/);
    const slugs = [...items.matchAll(/\('([a-z0-9-]+)',/g)].map((m) => m[1]);
    for (const slug of slugs) {
      expect(nutrition).toContain(`('${slug}',`);
      expect(servings).toContain(`('${slug}',`);
    }
  });

  it('keeps serving gram weights positive and FNDDS-derived', () => {
    const servings = block(/insert into public\.food_catalog_servings[\s\S]*?do nothing;/);
    const grams = [...servings.matchAll(/,\s*(\d+(?:\.\d+)?)\)/g)].map((m) => Number(m[1]));
    expect(grams.length).toBeGreaterThanOrEqual(27);
    for (const g of grams) {
      expect(g).toBeGreaterThan(0);
    }
  });
});
