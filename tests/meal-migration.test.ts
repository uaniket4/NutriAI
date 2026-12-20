import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migrationPath = new URL(
  '../supabase/migrations/20261212000000_meal_logging.sql',
  import.meta.url,
);
const migration = readFileSync(migrationPath, 'utf8');

describe('meal logging migration security and schema', () => {
  it('uses a private RPC mutation boundary', () => {
    expect(migration).toContain('security definer');
    expect(migration).toContain("set search_path = ''");
    expect(migration).toContain('revoke all on function public.add_meal_item');
    expect(migration).toContain('to authenticated');
  });

  it('enforces parent uniqueness and idempotency uniqueness', () => {
    expect(migration).toContain('unique (user_id, log_date, meal_type)');
    expect(migration).toContain('primary key (user_id, idempotency_key)');
  });

  it('stores historical nutrient bases and provenance', () => {
    expect(migration).toContain('energy_kcal_basis_per_100g');
    expect(migration).toContain('protein_g_basis_per_100g');
    expect(migration).toContain('source_id text not null');
    expect(migration).toContain('source_reference text not null');
    expect(migration).toContain('source_context text not null');
  });

  it('does not grant direct meal-table writes to authenticated users', () => {
    expect(migration).not.toMatch(/grant\s+(insert|update|delete)[^;]*on public\.meal_(logs|log_items)/i);
  });
});
