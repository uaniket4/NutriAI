import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractProviderUsage } from '../src/lib/provider-usage';

const migrationSource = readFileSync(
  new URL('../supabase/migrations/20261225000000_ai_usage_monitoring.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const recognizeSource = readFileSync(
  new URL('../supabase/functions/recognize-food/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const coachSource = readFileSync(
  new URL('../supabase/functions/nutrition-coach/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

describe('extractProviderUsage', () => {
  it('returns null for missing or malformed bodies', () => {
    expect(extractProviderUsage(null)).toBeNull();
    expect(extractProviderUsage(undefined)).toBeNull();
    expect(extractProviderUsage('text')).toBeNull();
    expect(extractProviderUsage({})).toBeNull();
    expect(extractProviderUsage({ result: { response: 'hi' } })).toBeNull();
  });

  it('reads top-level usage (OpenAI-style token counts)', () => {
    expect(extractProviderUsage({
      usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
    })).toEqual({ promptTokens: 120, completionTokens: 30, neurons: null });
  });

  it('reads result.usage with neurons (Workers AI shape)', () => {
    expect(extractProviderUsage({
      result: { response: 'ok', usage: { prompt_tokens: 10, completion_tokens: 5, neurons: 1.5 } },
    })).toEqual({ promptTokens: 10, completionTokens: 5, neurons: 1.5 });
  });

  it('never fabricates values for absent fields', () => {
    const usage = extractProviderUsage({ usage: { neurons: 2 } });
    expect(usage).toEqual({ promptTokens: null, completionTokens: null, neurons: 2 });
  });

  it('rejects negative and non-numeric values', () => {
    expect(extractProviderUsage({ usage: { prompt_tokens: -5, neurons: 'x' } })).toBeNull();
  });
});

describe('recognition usage telemetry migration', () => {
  it('creates food_recognition_usage_events with RLS and no client grants', () => {
    expect(migrationSource).toContain('create table public.food_recognition_usage_events');
    expect(migrationSource).toContain('alter table public.food_recognition_usage_events enable row level security');
    expect(migrationSource).toContain(
      'revoke all on public.food_recognition_usage_events from public, anon, authenticated',
    );
    expect(migrationSource).not.toMatch(
      /grant .* on public\.food_recognition_usage_events/,
    );
  });

  it('keeps provider usage columns nullable (absence is not fabricated)', () => {
    expect(migrationSource).toContain('provider_prompt_tokens numeric');
    expect(migrationSource).toContain('provider_completion_tokens numeric');
    expect(migrationSource).toContain('provider_neurons numeric');
    expect(migrationSource).toContain('add column provider_prompt_tokens numeric');
  });

  it('restricts record and report RPCs to service_role', () => {
    for (const fn of [
      'record_food_recognition_usage',
      'record_coach_usage',
      'get_ai_usage_report',
      'get_user_ai_usage',
      'evaluate_usage_alerts',
    ]) {
      expect(migrationSource).toContain(`function public.${fn}`);
    }
    const grants = migrationSource.match(/grant execute on function public\.\w+\([^)]*\) to service_role/g) ?? [];
    expect(grants.length).toBe(5);
    expect(migrationSource).not.toMatch(/grant execute on function public\.\w+\([^)]*\) to authenticated/);
    expect(migrationSource).not.toMatch(/grant execute on function public\.\w+\([^)]*\) to anon/);
  });

  it('includes retention pruning inside the record RPCs', () => {
    expect(migrationSource).toContain("interval '400 days'");
    expect(migrationSource).toContain('delete from public.coach_usage_counters');
  });

  it('indexes event tables for reporting windows', () => {
    expect(migrationSource).toContain('food_recognition_usage_events_user_date_idx');
    expect(migrationSource).toContain('food_recognition_usage_events_status_idx');
    expect(migrationSource).toContain('coach_usage_events_created_idx');
  });

  it('does not weaken quota or claim functions', () => {
    expect(migrationSource).not.toContain('reserve_coach_inference');
    expect(migrationSource).not.toContain('claim_food_recognition_v2');
    expect(migrationSource).not.toContain('complete_food_recognition');
    expect(migrationSource).not.toContain('release_food_recognition');
  });
});

describe('recognition edge function telemetry', () => {
  it('records usage events for every terminal outcome', () => {
    for (const status of [
      "'replay'",
      "'duplicate_processing'",
      "'conflict'",
      "'reconciliation'",
      "'rate_limited'",
      "'quota_unavailable'",
      "'persist_failed'",
      "'completed'",
    ]) {
      expect(recognizeSource).toContain(`trackUsage(${status}`);
    }
    // Provider failures are classified by helper, not a literal status.
    expect(recognizeSource).toContain('providerErrorCategory(error)');
    expect(recognizeSource).toContain("'provider_timeout'");
    expect(recognizeSource).toContain("'provider_error'");
  });

  it('writes telemetry through the service-role RPC only', () => {
    expect(recognizeSource).toContain("rpc('record_food_recognition_usage'");
    expect(recognizeSource).toContain('serviceClient.rpc');
  });

  it('telemetry failure is logged and never thrown', () => {
    const start = recognizeSource.indexOf('async function recordRecognitionUsage');
    const end = recognizeSource.indexOf('Deno.serve');
    const body = recognizeSource.slice(start, end);
    expect(body).toContain('food_recognition.usage_record_failed');
    expect(body).not.toContain('throw');
  });

  it('does not log image data, prompts or message content', () => {
    expect(recognizeSource).not.toMatch(/imageBase64.*console\.(log|error|warn)/);
    expect(recognizeSource).not.toMatch(/prompt.*console\.(log|error|warn)/i);
  });
});

describe('coach edge function telemetry', () => {
  it('passes measured provider usage into record_coach_usage', () => {
    expect(coachSource).toContain('p_provider_prompt_tokens');
    expect(coachSource).toContain('p_provider_completion_tokens');
    expect(coachSource).toContain('p_provider_neurons');
    expect(coachSource).toContain('extractProviderUsage(body)');
  });
});
