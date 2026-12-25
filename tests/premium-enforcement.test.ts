import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migrationSource = readFileSync(
  new URL('../supabase/migrations/20261230000000_premium_enforcement.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const webhookSource = readFileSync(
  new URL('../supabase/functions/revenuecat-webhook/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const syncSource = readFileSync(
  new URL('../supabase/functions/sync-entitlement/index.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const sharedRcSource = readFileSync(
  new URL('../supabase/functions/_shared/revenuecat-entitlement.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const lifetimeSource = readFileSync(
  new URL('../supabase/migrations/20261231000000_is_premium_lifetime_grants.sql', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

const purchasesServiceSource = readFileSync(
  new URL('../src/features/premium/purchases-service.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

describe('premium enforcement migration', () => {
  it('defines configurable per-plan daily limits', () => {
    expect(migrationSource).toContain('create table public.plan_limits');
    expect(migrationSource).toContain('daily_scan_limit');
    expect(migrationSource).toContain('daily_coach_limit');
    expect(migrationSource).toContain("('free', 2, 5)");
    expect(migrationSource).toContain("('premium', 10, 50)");
    // Limits are operator-managed only; end users get no table access.
    expect(migrationSource).toContain(
      'revoke all on public.plan_limits from public, anon, authenticated',
    );
  });

  it('is_premium requires an unexpired row in a granting status', () => {
    expect(migrationSource).toContain('create function public.is_premium(p_user_id uuid)');
    expect(migrationSource).toContain('s.expires_at > pg_catalog.now()');
    expect(migrationSource).toContain("s.status in ('active', 'cancelled', 'billing_issue')");
    // Authenticated callers can only resolve their own entitlement.
    expect(migrationSource).toContain('auth.uid()) <> p_user_id');
    expect(migrationSource).toContain(
      'grant execute on function public.is_premium(uuid) to authenticated, service_role',
    );
  });

  it('is_premium accepts non-expiring grants but not revoked rows', () => {
    // Lifetime/promotional RevenueCat entitlements have no expires_date; the
    // writers store expires_at = null. The status filter still excludes
    // 'expired'/'inactive' rows, so null alone cannot grant premium.
    expect(lifetimeSource).toContain('s.expires_at is null or s.expires_at > pg_catalog.now()');
    expect(lifetimeSource).toContain("s.status in ('active', 'cancelled', 'billing_issue')");
    expect(lifetimeSource).not.toContain('s.expires_at is not null');
    // The function is replaced, not duplicated.
    expect(lifetimeSource).toContain('create or replace function public.is_premium(p_user_id uuid)');
  });

  it('scan claims resolve the daily cap per plan instead of a hardcoded 2', () => {
    for (const fn of ['claim_food_recognition', 'claim_food_recognition_v2']) {
      const start = migrationSource.indexOf(`function public.${fn}(`);
      expect(start).toBeGreaterThan(-1);
      const body = migrationSource.slice(start, migrationSource.indexOf('$$;', start));
      expect(body).toContain('public.is_premium(v_user_id)');
      expect(body).toContain('daily_scan_limit');
      expect(body).not.toContain('v_count >= 2');
      // The plan-limit SELECT INTO must run BEFORE the usage SELECT: any
      // SELECT INTO between them overwrites FOUND and silently corrupts the
      // not-found branch (verified against a live database — claims were
      // accepted without writing quota rows).
      expect(body.indexOf('daily_scan_limit')).toBeLessThan(
        body.indexOf('from public.food_recognition_daily_usage as usage'),
      );
    }
    // The legacy 0..2 counter constraint would reject premium usage.
    expect(migrationSource).toContain(
      'drop constraint food_recognition_daily_usage_request_count_check',
    );
    expect(migrationSource).toContain('check (request_count between 0 and 1000)');
  });

  it('coach reservations apply the lower of the env ceiling and the plan limit', () => {
    const start = migrationSource.indexOf('function public.reserve_coach_inference');
    const body = migrationSource.slice(start, migrationSource.indexOf('$$;', start));
    expect(body).toContain('daily_coach_limit');
    expect(body).toContain('public.is_premium(p_user_id)');
    expect(body).toContain('least(p_limit, coalesce(v_tier_limit, 0))');
    // Fail closed when plan_limits is missing.
    expect(body).toContain('coalesce(v_tier_limit, 0)');
  });
});

describe('revenuecat webhook handling', () => {
  it('handles TRANSFER before the single-user app_user_id gate', () => {
    const transferIdx = webhookSource.indexOf("event.type === 'TRANSFER'");
    const uuidGateIdx = webhookSource.indexOf('uuidPattern.test(appUserId)');
    expect(transferIdx).toBeGreaterThan(-1);
    expect(uuidGateIdx).toBeGreaterThan(-1);
    expect(transferIdx).toBeLessThan(uuidGateIdx);
    expect(webhookSource).toContain('transferred_from');
    expect(webhookSource).toContain('transferred_to');
  });

  it('resolves transfer users through verified entitlement state', () => {
    // TRANSFER payloads carry no entitlement fields; both sides are looked
    // up via the RevenueCat API (see subscription-lifecycle.test.ts).
    const handlerStart = webhookSource.indexOf('async function handleTransfer');
    const handlerEnd = webhookSource.indexOf('Deno.serve(');
    const body = webhookSource.slice(handlerStart, handlerEnd);
    expect(body).toContain('fetchPremiumEntitlement');
    expect(body).toContain("status: state.status === 'active' ? 'active' : 'expired'");
  });

  it('revokes access for support-refund cancellations', () => {
    expect(webhookSource).toContain("event.cancel_reason === 'CUSTOMER_SUPPORT'");
    const refundIdx = webhookSource.indexOf("event.cancel_reason === 'CUSTOMER_SUPPORT'");
    const revokeIdx = webhookSource.indexOf("fields.status = 'expired'");
    expect(revokeIdx).toBeGreaterThan(refundIdx);
    // Revocation uses the event time, not the future expires_at.
    expect(webhookSource).toContain('fields.expires_at = new Date(eventAtMs).toISOString()');
  });

  it('extends subscriptions without regressing status or expiry', () => {
    expect(webhookSource).toContain("'SUBSCRIPTION_EXTENDED'");
    expect(webhookSource).toContain("'extend'");
    expect(webhookSource).toContain('Math.max(...candidates)');
  });

  it('keeps the ordering guard so stale events cannot regress state', () => {
    expect(webhookSource).toContain('last_event_at');
    expect(webhookSource).toContain('>= eventAtMs');
  });
});

describe('sync-entitlement edge function', () => {
  it('takes the user id only from the verified JWT', () => {
    expect(syncSource).toContain('supabase.auth.getUser(bearerToken)');
    expect(syncSource).toContain('const userId = userData.user.id');
    // No request body is parsed for identity.
    expect(syncSource).not.toContain('req.json()');
    expect(syncSource).not.toContain('request.json()');
  });

  it('verifies against RevenueCat with a server-side secret', () => {
    expect(syncSource).toContain("Deno.env.get('REVENUECAT_SECRET_API_KEY')");
    expect(syncSource).toContain('fetchPremiumEntitlement');
    expect(sharedRcSource).toContain('api.revenuecat.com/v1');
    expect(sharedRcSource).toContain('/subscribers/');
  });

  it('maps RevenueCat stores onto the subscriptions.store constraint', () => {
    for (const value of ['APP_STORE', 'PLAY_STORE', 'STRIPE', 'PROMOTIONAL', 'OTHER']) {
      expect(sharedRcSource).toContain(`'${value}'`);
    }
  });

  it('does not create subscription rows for users who never subscribed', () => {
    const noneIdx = syncSource.indexOf("state.status === 'none'");
    expect(noneIdx).toBeGreaterThan(-1);
    const guard = syncSource.slice(noneIdx);
    // The none path only revokes an existing row before returning early.
    expect(guard).toContain(".eq('user_id', userId)");
    expect(guard).toContain('existing');
    expect(guard).toContain("return jsonResponse({ premium: false, expires_at: null }, 200);");
  });
});

describe('client entitlement sync', () => {
  it('syncs the server mirror after purchase and restore', () => {
    const purchaseIdx = purchasesServiceSource.indexOf('purchasePackage(pkg)');
    const restoreIdx = purchasesServiceSource.indexOf('restorePurchases()');
    expect(purchaseIdx).toBeGreaterThan(-1);
    expect(restoreIdx).toBeGreaterThan(-1);
    const purchaseSync = purchasesServiceSource.indexOf('await syncEntitlement()', purchaseIdx);
    const restoreSync = purchasesServiceSource.indexOf('await syncEntitlement()', restoreIdx);
    expect(purchaseSync).toBeGreaterThan(purchaseIdx);
    expect(restoreSync).toBeGreaterThan(restoreIdx);
  });

  it('invokes the sync-entitlement function over POST', () => {
    expect(purchasesServiceSource).toContain("functions.invoke<EntitlementSync>('sync-entitlement'");
    expect(purchasesServiceSource).toContain("method: 'POST'");
  });
});
