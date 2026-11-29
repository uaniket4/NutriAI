import { describe, expect, it } from 'vitest';

import { isPublishableSupabaseKey, isSupabaseUrl } from '../src/lib/supabase-config';

describe('Supabase public client configuration', () => {
  it('accepts project URLs but rejects the template placeholder', () => {
    expect(isSupabaseUrl('https://my-project.supabase.co')).toBe(true);
    expect(isSupabaseUrl('http://127.0.0.1:54321')).toBe(true);
    expect(isSupabaseUrl('https://your-project-ref.supabase.co')).toBe(false);
    expect(isSupabaseUrl('not-a-url')).toBe(false);
  });

  it('accepts publishable and anon keys but rejects service-role or malformed keys', () => {
    const jwt = (payload: object) => `header.${btoa(JSON.stringify(payload))}.signature`;
    expect(isPublishableSupabaseKey('sb_publishable_example')).toBe(true);
    expect(isPublishableSupabaseKey(jwt({ role: 'anon' }))).toBe(true);
    expect(isPublishableSupabaseKey(jwt({ role: 'service_role' }))).toBe(false);
    expect(isPublishableSupabaseKey('sb_secret_do_not_expose')).toBe(false);
    expect(isPublishableSupabaseKey('your-supabase-publishable-or-anon-key')).toBe(false);
  });
});
