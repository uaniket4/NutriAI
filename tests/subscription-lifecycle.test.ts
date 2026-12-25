import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const webhookSource = readFileSync(
  new URL('../supabase/functions/revenuecat-webhook/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const syncSource = readFileSync(
  new URL('../supabase/functions/sync-entitlement/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const sharedSource = readFileSync(
  new URL('../supabase/functions/_shared/revenuecat-entitlement.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const migrationSource = readFileSync(
  new URL('../supabase/migrations/20261230000000_premium_enforcement.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const expiryGuardSource = readFileSync(
  new URL('../supabase/migrations/20270102000000_subscription_expiry_guard.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

describe('TRANSFER webhook', () => {
  it('verifies entitlements via the RevenueCat API instead of trusting event fields', () => {
    // The official TRANSFER payload carries no expiration_at_ms,
    // entitlement_ids or product_id — only transferred_from/transferred_to.
    // Granting 'active' with a null expires_at would leave the destination
    // user on Free limits.
    const handlerStart = webhookSource.indexOf('async function handleTransfer');
    const handlerEnd = webhookSource.indexOf('Deno.serve(');
    const body = webhookSource.slice(handlerStart, handlerEnd);
    expect(body).toContain('fetchPremiumEntitlement');
    expect(body).not.toContain('expires_at: toExpiry');
  });

  it('requires the RevenueCat secret to process transfers', () => {
    expect(webhookSource).toContain("Deno.env.get('REVENUECAT_SECRET_API_KEY')");
  });

  it('revokes transferred_from users based on verified state, not assumptions', () => {
    const handlerStart = webhookSource.indexOf('async function handleTransfer');
    const handlerEnd = webhookSource.indexOf('Deno.serve(');
    const body = webhookSource.slice(handlerStart, handlerEnd);
    // Both sides are resolved through the same verified lookup.
    expect(body).toContain('[...transferredTo, ...transferredFrom]');
    expect(body).toContain('fetchPremiumEntitlement');
  });
});

describe('sync-entitlement correctness', () => {
  it('delegates entitlement resolution to the shared RevenueCat verifier', () => {
    expect(syncSource).toContain('fetchPremiumEntitlement');
  });

  it('does not grant premium for expired entitlements', () => {
    expect(sharedSource).toContain('effectiveMs > Date.now()');
    expect(sharedSource).toContain("status: isActive ? 'active' : 'expired'");
  });

  it('does not grant premium for refunded subscriptions', () => {
    expect(sharedSource).toContain('refunded_at');
    expect(sharedSource).toContain('refunded');
  });

  it('keeps premium through the store billing grace period', () => {
    expect(sharedSource).toContain('grace_period_expires_date');
    expect(sharedSource).toContain('laterIso');
  });

  it('stamps last_event_at so webhook ordering treats sync as newest known state', () => {
    expect(syncSource).toContain('last_event_at');
  });
});

describe('premium status definition', () => {
  it('billing_issue remains a premium-granting status', () => {
    expect(migrationSource).toContain("s.status in ('active', 'cancelled', 'billing_issue')");
    expect(webhookSource).toContain("'billing_issue'");
  });
});

describe('granting writes always carry an access-end', () => {
  it('the database rejects granting statuses with null expires_at', () => {
    expect(expiryGuardSource).toContain('subscriptions_granting_requires_expiry');
    expect(expiryGuardSource).toContain("status not in ('active', 'cancelled', 'billing_issue')");
    expect(expiryGuardSource).toContain('expires_at is not null');
  });

  it('lifetime grants are stored as infinity, never null', () => {
    expect(sharedSource).toContain("'infinity'");
    expect(sharedSource).toContain('effectiveExpiry ?? (isActive ? \'infinity\' : null)');
  });

  it('the webhook verifies granting events that lack expiration_at_ms', () => {
    // A payload missing expiration must not reach the upsert as
    // status=granting + expires_at=null; it is resolved via the API first.
    expect(webhookSource).toContain('PREMIUM_GRANTING_STATUSES.has(status) && expiresAt === null');
    expect(webhookSource).toContain('fetchPremiumEntitlement');
  });

  it('extend mode never shortens a stored infinity grant', () => {
    expect(webhookSource).toContain("expiresAt = 'infinity'");
    expect(webhookSource).toContain('Number.isFinite');
  });
});
