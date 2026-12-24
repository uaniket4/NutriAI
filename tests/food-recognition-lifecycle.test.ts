import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  computeRecognitionFingerprint,
  PROMPT_VERSION,
} from '@/features/food-recognition/request-fingerprint';

const migrationUrl = new URL(
  '../supabase/migrations/20261214000000_food_recognition_request_lifecycle.sql',
  import.meta.url,
);
const edgeUrl = new URL(
  '../supabase/functions/recognize-food/index.ts',
  import.meta.url,
);
const migrationSql = readFileSync(migrationUrl, 'utf8').replace(/\r\n/g, '\n');
const edgeSource = readFileSync(edgeUrl, 'utf8').replace(/\r\n/g, '\n');

const baseFingerprintInput = {
  imageBase64: 'aGVsbG8=',
  language: 'en',
  model: '@cf/meta/llama-4-scout-17b-16e-instruct',
};

describe('recognition request fingerprint', () => {
  it('is stable for identical recognition parameters', async () => {
    const first = await computeRecognitionFingerprint(baseFingerprintInput);
    const second = await computeRecognitionFingerprint(baseFingerprintInput);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when the image changes', async () => {
    const original = await computeRecognitionFingerprint(baseFingerprintInput);
    const changed = await computeRecognitionFingerprint({
      ...baseFingerprintInput,
      imageBase64: 'd29ybGQ=',
    });
    expect(changed).not.toBe(original);
  });

  it('changes when the language changes', async () => {
    const original = await computeRecognitionFingerprint(baseFingerprintInput);
    const changed = await computeRecognitionFingerprint({ ...baseFingerprintInput, language: 'hi' });
    expect(changed).not.toBe(original);
  });

  it('changes when the model changes', async () => {
    const original = await computeRecognitionFingerprint(baseFingerprintInput);
    const changed = await computeRecognitionFingerprint({ ...baseFingerprintInput, model: 'other-model' });
    expect(changed).not.toBe(original);
  });

  it('changes when the prompt/schema version changes', async () => {
    const original = await computeRecognitionFingerprint(baseFingerprintInput);
    const changed = await computeRecognitionFingerprint({
      ...baseFingerprintInput,
      promptVersion: `${PROMPT_VERSION}-next`,
    });
    expect(changed).not.toBe(original);
  });
});

describe('lifecycle migration security (static)', () => {
  it('keeps the legacy claim function for backward compatibility', () => {
    expect(migrationSql).not.toContain('drop function public.claim_food_recognition(');
    expect(migrationSql).not.toContain('drop function if exists public.claim_food_recognition(');
  });

  it('creates the v2 claim RPC restricted to authenticated users', () => {
    expect(migrationSql).toContain('create function public.claim_food_recognition_v2');
    expect(migrationSql).toContain(
      'revoke all on function public.claim_food_recognition_v2(uuid, text) from public, anon, service_role',
    );
    expect(migrationSql).toContain(
      'grant execute on function public.claim_food_recognition_v2(uuid, text) to authenticated',
    );
  });

  it('denies authenticated users direct completion and release', () => {
    for (const signature of [
      'complete_food_recognition(uuid, uuid, jsonb)',
      'release_food_recognition(uuid, uuid)',
      'mark_food_recognition_needs_reconciliation(uuid, uuid)',
    ]) {
      expect(migrationSql).toContain(
        `revoke all on function public.${signature} from public, anon, authenticated`,
      );
      expect(migrationSql).toContain(`grant execute on function public.${signature} to service_role`);
      expect(migrationSql).not.toContain(`grant execute on function public.${signature} to authenticated`);
    }
  });

  it('binds claims to a payload fingerprint before any status handling', () => {
    expect(migrationSql).toContain('payload_fingerprint text not null');
    expect(migrationSql).toContain('p_payload_fingerprint');
    expect(migrationSql).toContain('v_existing.payload_fingerprint <> p_payload_fingerprint');
    expect(migrationSql).toContain('{"status":"conflict"}');
    const fingerprintCheck = migrationSql.indexOf('payload_fingerprint <> p_payload_fingerprint');
    const claimStart = migrationSql.indexOf('create function public.claim_food_recognition_v2');
    const claimEnd = migrationSql.indexOf('create function public.complete_food_recognition');
    const claimBody = migrationSql.slice(claimStart, claimEnd);
    const replayReturn = claimBody.indexOf("jsonb_build_object('status', 'completed'");
    const bodyFingerprintIndex = claimBody.indexOf('payload_fingerprint <> p_payload_fingerprint');
    const conflictReturn = claimBody.indexOf('{"status":"conflict"}');
    expect(fingerprintCheck).toBeGreaterThan(-1);
    // Fingerprint comparison must precede the completed-replay return; the
    // foreign-user 'duplicate' return legitimately precedes it.
    expect(bodyFingerprintIndex).toBeLessThan(replayReturn);
    expect(conflictReturn).toBeGreaterThan(bodyFingerprintIndex);
  });

  it('refunds releases against the request usage_date, not the current date', () => {
    const releaseStart = migrationSql.indexOf('create function public.release_food_recognition');
    const releaseEnd = migrationSql.indexOf('create function public.mark_food_recognition_needs_reconciliation');
    const releaseBody = migrationSql.slice(releaseStart, releaseEnd);
    expect(releaseBody).toContain('returning usage_date into v_usage_date');
    expect(releaseBody).toContain('usage_date = v_usage_date');
    expect(releaseBody).not.toContain('v_usage_date date;\n  v_usage_date :=');
  });

  it('uses the original usage_date for stale-claim refunds too', () => {
    const claimStart = migrationSql.indexOf('create function public.claim_food_recognition_v2');
    const completeStart = migrationSql.indexOf('create function public.complete_food_recognition');
    const claimBody = migrationSql.slice(claimStart, completeStart);
    expect(claimBody).toContain('usage_date = v_existing.usage_date');
  });

  it('models needs_reconciliation as a non-refundable, non-replayable state', () => {
    expect(migrationSql).toContain("'needs_reconciliation'");
    const claimStart = migrationSql.indexOf('create function public.claim_food_recognition_v2');
    const claimBody = migrationSql.slice(claimStart);
    expect(claimBody).toContain('{"status":"reconciliation"}');
    expect(migrationSql).toContain("set status = 'needs_reconciliation'");
    expect(migrationSql).toContain("and status = 'in_progress'");
  });

  it('prunes only completed results past the retention window', () => {
    expect(migrationSql).toContain("status = 'completed'");
    expect(migrationSql).toContain("completed_at < pg_catalog.now() - v_retention");
    expect(migrationSql).toContain("interval '7 days'");
    const pruneIndex = migrationSql.indexOf('delete from public.food_recognition_requests\n  where status = \'completed\'');
    expect(pruneIndex).toBeGreaterThan(-1);
    expect(migrationSql.slice(pruneIndex, pruneIndex + 300)).not.toContain('needs_reconciliation');
    expect(migrationSql.slice(pruneIndex, pruneIndex + 300)).not.toContain('in_progress');
  });

  it('enables RLS and revokes direct table access', () => {
    expect(migrationSql).toContain('alter table public.food_recognition_requests enable row level security');
    expect(migrationSql).toContain(
      'revoke all on public.food_recognition_requests from anon, authenticated',
    );
  });
});

describe('edge function lifecycle handling (static)', () => {
  it('computes the fingerprint server-side and calls the v2 claim', () => {
    expect(edgeSource).toContain('computeRecognitionFingerprint');
    expect(edgeSource).toContain('claim_food_recognition_v2');
    expect(edgeSource).toContain('p_payload_fingerprint');
    expect(edgeSource).not.toContain('p_payload_fingerprint: input');
  });

  it('falls back to the legacy claim when the v2 RPC is absent', () => {
    expect(edgeSource).toContain('PGRST202');
    expect(edgeSource).toContain("rpc('claim_food_recognition'");
  });

  it('uses a service-role client for lifecycle mutations only', () => {
    expect(edgeSource).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(edgeSource).toContain('complete_food_recognition');
    expect(edgeSource).toContain('release_food_recognition');
    expect(edgeSource).toContain('mark_food_recognition_needs_reconciliation');
    expect(edgeSource).toContain('p_user_id');
  });

  it('releases the claim only around provider inference', () => {
    const catchIndex = edgeSource.indexOf('releaseRecognitionClaim(serviceClient');
    const identifyIndex = edgeSource.indexOf('await identifyFoods(');
    expect(catchIndex).toBeGreaterThan(-1);
    expect(identifyIndex).toBeGreaterThan(-1);
    expect(catchIndex).toBeGreaterThan(identifyIndex);
  });

  it('releases the claim when catalogue matching fails before persistence', () => {
    // Provider inference succeeded but nothing was persisted, so the claim is
    // safe to release exactly like a provider failure — the same requestId can
    // be retried immediately instead of waiting for the stale-claim window.
    const occurrences = edgeSource.match(/releaseRecognitionClaim\(serviceClient/g) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
    const matchIndex = edgeSource.indexOf('await matchCatalogueCandidates(');
    const releaseAfterMatch = edgeSource.indexOf('releaseRecognitionClaim(serviceClient', matchIndex);
    expect(matchIndex).toBeGreaterThan(-1);
    expect(releaseAfterMatch).toBeGreaterThan(matchIndex);
  });

  it('marks persistence failures for reconciliation instead of silently succeeding', () => {
    expect(edgeSource).toContain('persistRecognitionResult');
    expect(edgeSource).toContain('food_recognition.persistence_failed');
    expect(edgeSource).toContain("data === 'completed'");
  });
});
