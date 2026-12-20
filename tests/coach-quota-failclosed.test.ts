import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const edgeUrl = new URL(
  '../supabase/functions/nutrition-coach/index.ts',
  import.meta.url,
);
const edgeSource = readFileSync(edgeUrl, 'utf8').replace(/\r\n/g, '\n');

// Extract the reserveInference function body for focused assertions.
const reserveStart = edgeSource.indexOf('async function reserveInference');
const reserveEnd = edgeSource.indexOf('\n}', reserveStart);
const reserveBody = edgeSource.slice(reserveStart, reserveEnd);

describe('coach quota reservation (fail-closed)', () => {
  it('only explicit reserved/limit RPC results are accepted', () => {
    expect(reserveBody).toContain("data === 'reserved' || data === 'limit'");
    expect(reserveBody).toContain('return data;');
  });

  it('bounds retries to two attempts with a short delay', () => {
    expect(reserveBody).toContain('const maxAttempts = 2;');
    expect(reserveBody).toContain('setTimeout(resolve, 250)');
    expect(reserveBody).not.toContain('while (true)');
  });

  it('returns unavailable after exhausted attempts, never reserved', () => {
    expect(reserveBody.trimEnd().endsWith("return 'unavailable';")).toBe(true);
  });

  it('logs infrastructure failures without user content', () => {
    expect(reserveBody).toContain("event: 'nutrition_coach.quota_failed'");
    expect(reserveBody).not.toMatch(/p_content|prompt|conversation content/i);
  });
});

describe('coach quota enforcement at call sites', () => {
  it('stateless chat denies inference when reservation is unavailable', () => {
    const start = edgeSource.indexOf('async function handleStatelessChat');
    const end = edgeSource.indexOf('async function reserveInference');
    const body = edgeSource.slice(start, end);
    expect(body).toContain("reservation === 'limit'");
    expect(body).toContain("reservation === 'unavailable'");
    expect(body).toContain("status: 'quota_unavailable'");
    expect(body).toContain("throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE'");
    // The unavailable branch must appear before any provider call.
    const unavailableIdx = body.indexOf("reservation === 'unavailable'");
    const inferIdx = body.indexOf('generateCoachReply(');
    expect(unavailableIdx).toBeGreaterThan(-1);
    expect(inferIdx).toBeGreaterThan(unavailableIdx);
  });

  it('persistent send denies inference when reservation is unavailable', () => {
    const start = edgeSource.indexOf('async function handlePersistentSend');
    const end = edgeSource.indexOf('async function fetchConversationHistory');
    const body = edgeSource.slice(start, end);
    expect(body).toContain("reservation === 'limit'");
    expect(body).toContain("reservation === 'unavailable'");
    expect(body).toContain("status: 'quota_unavailable'");
    expect(body).toContain("throw new EdgeRequestError(503, 'PROVIDER_UNAVAILABLE'");
    const unavailableIdx = body.indexOf("reservation === 'unavailable'");
    const inferIdx = body.indexOf('generateCoachReply(');
    expect(unavailableIdx).toBeGreaterThan(-1);
    expect(inferIdx).toBeGreaterThan(unavailableIdx);
  });

  it('replay and duplicate paths return before any reservation', () => {
    const start = edgeSource.indexOf('async function handlePersistentSend');
    const end = edgeSource.indexOf('async function fetchConversationHistory');
    const body = edgeSource.slice(start, end);
    const claimIdx = body.indexOf("claimStatus === 'completed'");
    const reserveIdx = body.indexOf('reserveInference(serviceClient');
    const processingIdx = body.indexOf("claimStatus === 'processing'");
    expect(claimIdx).toBeGreaterThan(-1);
    expect(processingIdx).toBeGreaterThan(claimIdx);
    expect(reserveIdx).toBeGreaterThan(processingIdx);
  });

  it('quota_unavailable is a recorded usage status', () => {
    expect(edgeSource).toContain("| 'quota_unavailable'");
    expect(edgeSource).toContain("p_status: event.status");
  });

  it('no fallback path treats unknown reservation results as permission', () => {
    // Every non-reserved/non-limit outcome must surface as unavailable -> 503.
    expect(edgeSource).not.toContain("return 'reserved' : 'limit'");
    expect(edgeSource.match(/reservation === 'unavailable'/g)?.length).toBe(2);
  });
});
