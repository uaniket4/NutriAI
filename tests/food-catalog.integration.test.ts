import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '@/lib/database.types';

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const integration = describe.skipIf(!url || !anonKey);

integration('food catalogue read access and search', () => {
  let client: SupabaseClient<Database>;

  beforeAll(() => {
    client = createClient<Database>(url!, anonKey!);
  });

  it('allows public reads but rejects catalogue writes', async () => {
    const { data: items, error: readError } = await client
      .from('food_catalog_items')
      .select('slug')
      .eq('is_active', true)
      .limit(1);

    expect(readError).toBeNull();
    expect(items?.length).toBe(1);

    const { error: writeError } = await client.from('food_catalog_items').insert({
      slug: 'unauthorized-test-item',
      category: 'other',
      preparation_state: 'raw',
      dietary_classification: 'unknown',
    });

    expect(writeError?.code).toBe('42501');
  });

  it('searches aliases across languages and applies filters and pagination', async () => {
    const [englishAlias, marathiName, firstDal, secondDal] = await Promise.all([
      client.rpc('search_food_catalog', { p_query: 'roti', p_language: 'en' }),
      client.rpc('search_food_catalog', { p_query: 'पोळी', p_language: 'mr' }),
      client.rpc('search_food_catalog', {
        p_query: 'dal',
        p_language: 'en',
        p_category: 'legume',
        p_dietary_classification: 'vegetarian',
        p_limit: 1,
        p_offset: 0,
      }),
      client.rpc('search_food_catalog', {
        p_query: 'dal',
        p_language: 'en',
        p_category: 'legume',
        p_dietary_classification: 'vegetarian',
        p_limit: 1,
        p_offset: 1,
      }),
    ]);

    expect(englishAlias.error).toBeNull();
    expect(englishAlias.data?.some((item) => item.slug === 'chapati-roti-commercial-whole-wheat')).toBe(true);
    expect(marathiName.error).toBeNull();
    expect(marathiName.data?.some((item) => item.slug === 'chapati-roti-commercial-whole-wheat')).toBe(true);
    expect(firstDal.error).toBeNull();
    expect(secondDal.error).toBeNull();
    expect(firstDal.data).toHaveLength(1);
    expect(secondDal.data).toHaveLength(1);
    expect(firstDal.data?.[0].id).not.toBe(secondDal.data?.[0].id);
  });

  it('rejects invalid search inputs', async () => {
    const { error } = await client.rpc('search_food_catalog', {
      p_query: 'x'.repeat(81),
      p_language: 'en',
    });
    expect(error?.code).toBe('22023');
  });
});
