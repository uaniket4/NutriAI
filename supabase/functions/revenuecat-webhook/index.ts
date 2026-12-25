// RevenueCat webhook -> public.subscriptions upsert.
// Deploy: supabase functions deploy revenuecat-webhook --no-verify-jwt
// Secrets: supabase secrets set REVENUECAT_WEBHOOK_SECRET=... (same value as
// the Authorization header configured in the RevenueCat dashboard webhook).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected by the platform.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

import { fetchPremiumEntitlement } from '../_shared/revenuecat-entitlement.ts';

const ACTIVE_EVENTS = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE']);
const INACTIVE_EVENTS = new Set(['EXPIRATION', 'SUBSCRIPTION_PAUSED']);
const CANCELLED_EVENTS = new Set(['CANCELLATION']);
const BILLING_EVENTS = new Set(['BILLING_ISSUE']);
// SUBSCRIPTION_EXTENDED and TRANSFER are handled by dedicated paths below;
// they are still recognised event types so they are never mistaken for
// unknown events.
const KNOWN_EVENTS = new Set([...ACTIVE_EVENTS, ...INACTIVE_EVENTS, ...CANCELLED_EVENTS, ...BILLING_EVENTS, 'SUBSCRIPTION_EXTENDED', 'TRANSFER']);

// Statuses that grant premium while expires_at is in the future. Mirrors
// public.is_premium() in the premium_enforcement migration.
const PREMIUM_GRANTING_STATUSES = new Set(['active', 'cancelled', 'billing_issue']);

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function statusForEvent(type: string): string {
  if (ACTIVE_EVENTS.has(type)) return 'active';
  if (CANCELLED_EVENTS.has(type)) return 'cancelled'; // still active until expires_at
  if (BILLING_EVENTS.has(type)) return 'billing_issue';
  if (INACTIVE_EVENTS.has(type)) return 'expired';
  return 'inactive';
}

function secretsMatch(provided: string | null, expected: string): boolean {
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i += 1) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

type ServiceClient = ReturnType<typeof createClient>;

type EventFields = {
  entitlement?: string;
  product_id?: string | null;
  store?: string | null;
  status: string;
  expires_at: string | null;
};

/**
 * Ordering-guarded upsert for one user. Skips the write when a
 * newer-or-equal event was already applied, so a delayed EXPIRATION cannot
 * regress a later RENEWAL. In 'extend' mode the later of the stored and
 * incoming expiry wins and a premium-granting stored status is preserved.
 */
async function applySubscriptionEvent(
  supabase: ServiceClient,
  userId: string,
  eventAtMs: number,
  eventType: string,
  fields: EventFields,
  mode: 'replace' | 'extend' = 'replace',
): Promise<'applied' | 'stale' | 'error'> {
  const { data: existing, error: lookupError } = await supabase
    .from('subscriptions')
    .select('last_event_at, expires_at, status')
    .eq('user_id', userId)
    .maybeSingle();
  if (lookupError) {
    console.error('subscriptions lookup failed', lookupError);
    return 'error';
  }
  if (existing?.last_event_at && new Date(existing.last_event_at).getTime() >= eventAtMs) {
    return 'stale';
  }

  let status = fields.status;
  let expiresAt = fields.expires_at;
  if (mode === 'extend') {
    // 'infinity' (verified lifetime grants) parses to an invalid Date — it
    // is not a finite candidate and must never be shortened by a dated
    // extension event.
    const isInfinite = (value: string | null | undefined) =>
      typeof value === 'string' && !Number.isFinite(new Date(value).getTime());
    if (isInfinite(existing?.expires_at) || isInfinite(expiresAt)) {
      expiresAt = 'infinity';
    } else {
      const storedMs = existing?.expires_at ? new Date(existing.expires_at).getTime() : null;
      const eventMs = expiresAt ? new Date(expiresAt).getTime() : null;
      const candidates = [storedMs, eventMs].filter((value): value is number => value !== null);
      if (candidates.length > 0) {
        expiresAt = new Date(Math.max(...candidates)).toISOString();
      }
    }
    if (existing?.status && PREMIUM_GRANTING_STATUSES.has(existing.status)) {
      status = existing.status;
    }
  }

  // A granting status must never be written with a null expires_at — the
  // subscriptions_granting_requires_expiry constraint rejects it, and an
  // unbounded grant is never correct. Payloads missing expiration_at_ms are
  // resolved against the RevenueCat API; 'infinity' is only stored for a
  // verified lifetime entitlement. The event-derived status (e.g.
  // 'cancelled') is preserved when the grant itself is confirmed.
  if (PREMIUM_GRANTING_STATUSES.has(status) && expiresAt === null) {
    const secret = Deno.env.get('REVENUECAT_SECRET_API_KEY');
    if (!secret) {
      console.error('granting event without expiry but entitlement verification is not configured');
      return 'error';
    }
    const state = await fetchPremiumEntitlement(secret, userId);
    if (state.status === 'error') return 'error';
    if (state.status === 'active') {
      expiresAt = state.expiresAt;
    } else {
      status = 'expired';
      expiresAt = new Date(eventAtMs).toISOString();
    }
  }

  const { error } = await supabase.from('subscriptions').upsert(
    {
      user_id: userId,
      entitlement: fields.entitlement ?? 'premium',
      product_id: fields.product_id ?? null,
      store: fields.store ?? null,
      status,
      expires_at: expiresAt,
      revenuecat_app_user_id: userId,
      last_event_type: eventType,
      last_event_at: new Date(eventAtMs).toISOString(),
    },
    { onConflict: 'user_id' },
  );

  if (error) {
    console.error('subscriptions upsert failed', error);
    return 'error';
  }
  return 'applied';
}

function eventFields(event: any): EventFields {
  return {
    entitlement: (event.entitlement_ids?.[0] as string | undefined) ?? 'premium',
    product_id: event.product_id ?? null,
    store: event.store ?? null,
    status: statusForEvent(event.type),
    expires_at: event.expiration_at_ms ? new Date(event.expiration_at_ms).toISOString() : null,
  };
}

function uuidList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && uuidPattern.test(entry));
}

async function handleTransfer(
  supabase: ServiceClient,
  event: any,
  eventAtMs: number,
): Promise<Response> {
  const transferredTo = uuidList(event.transferred_to);
  const transferredFrom = uuidList(event.transferred_from);
  if (transferredTo.length === 0 && transferredFrom.length === 0) {
    return new Response('ok (transfer without mapped users)', { status: 200 });
  }

  // The TRANSFER payload carries no entitlement fields (no expiration,
  // product or entitlement ids), so 'active' cannot be granted from the
  // event alone — a null expires_at would leave the destination on Free.
  // RevenueCat's own guidance is to verify entitlement state via the API.
  const secret = Deno.env.get('REVENUECAT_SECRET_API_KEY');
  if (!secret) {
    console.error('TRANSFER received but entitlement verification is not configured');
    return new Response('Server misconfigured', { status: 500 });
  }

  for (const userId of [...transferredTo, ...transferredFrom]) {
    const state = await fetchPremiumEntitlement(secret, userId);
    if (state.status === 'error') {
      // Let RevenueCat retry the webhook rather than writing a guess.
      return new Response('Database error', { status: 500 });
    }
    const result = await applySubscriptionEvent(supabase, userId, eventAtMs, 'TRANSFER', {
      entitlement: 'premium',
      product_id: state.productId,
      store: state.store,
      status: state.status === 'active' ? 'active' : 'expired',
      expires_at: state.expiresAt,
    });
    if (result === 'error') return new Response('Database error', { status: 500 });
  }
  return new Response('ok', { status: 200 });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  if (!secret || !secretsMatch(req.headers.get('authorization'), secret)) {
    return new Response('Unauthorized', { status: 401 });
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const event = payload?.event;
  if (!event?.type) return new Response('Missing event', { status: 400 });

  const eventAtMs = Number(event.event_timestamp_ms);
  if (!Number.isFinite(eventAtMs) || eventAtMs <= 0) {
    return new Response('Missing event timestamp', { status: 400 });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // TRANSFER carries transferred_from/transferred_to arrays instead of a
  // single mappable user id, so it is handled before the UUID gate.
  if (event.type === 'TRANSFER') {
    return await handleTransfer(supabase, event, eventAtMs);
  }

  const appUserId: string | undefined = event.app_user_id;
  // app_user_id is the Supabase user UUID (set via Purchases.logIn).
  // Anonymous RevenueCat ids ($RCAnonymousID:...) cannot be mapped; ack + skip.
  if (!appUserId || !uuidPattern.test(appUserId)) {
    return new Response('ok (anonymous, skipped)', { status: 200 });
  }

  // Unknown event types (TEST, experimental, future RC events) must not
  // mutate subscription state — an unrecognised type would otherwise map to
  // 'inactive' and could cancel a paying user's entitlement.
  if (!KNOWN_EVENTS.has(event.type)) return new Response('ok (unhandled event type)', { status: 200 });

  if (event.type === 'SUBSCRIPTION_EXTENDED') {
    // Support- or promotion-driven extension: keep the granting status and
    // never shorten an already-later expiry.
    const result = await applySubscriptionEvent(
      supabase,
      appUserId,
      eventAtMs,
      'SUBSCRIPTION_EXTENDED',
      { ...eventFields(event), status: 'active' },
      'extend',
    );
    if (result === 'error') return new Response('Database error', { status: 500 });
    if (result === 'stale') return new Response('ok (stale or duplicate event)', { status: 200 });
    return new Response('ok', { status: 200 });
  }

  const fields = eventFields(event);
  if (event.type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT') {
    // A support refund revokes access immediately — do not wait for the
    // stored expires_at, which may still be in the future.
    fields.status = 'expired';
    fields.expires_at = new Date(eventAtMs).toISOString();
  }

  const result = await applySubscriptionEvent(supabase, appUserId, eventAtMs, event.type, fields);
  if (result === 'error') return new Response('Database error', { status: 500 });
  if (result === 'stale') return new Response('ok (stale or duplicate event)', { status: 200 });
  return new Response('ok', { status: 200 });
});
