// RevenueCat webhook -> public.subscriptions upsert.
// Deploy: supabase functions deploy revenuecat-webhook --no-verify-jwt
// Secrets: supabase secrets set REVENUECAT_WEBHOOK_SECRET=... (same value as
// the Authorization header configured in the RevenueCat dashboard webhook).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are injected by the platform.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

const ACTIVE_EVENTS = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE']);
const INACTIVE_EVENTS = new Set(['EXPIRATION', 'SUBSCRIPTION_PAUSED']);
const CANCELLED_EVENTS = new Set(['CANCELLATION']);
const BILLING_EVENTS = new Set(['BILLING_ISSUE']);
const KNOWN_EVENTS = new Set([...ACTIVE_EVENTS, ...INACTIVE_EVENTS, ...CANCELLED_EVENTS, ...BILLING_EVENTS]);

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
  const appUserId: string | undefined = event?.app_user_id;
  if (!event?.type || !appUserId) return new Response('Missing event', { status: 400 });

  // app_user_id is the Supabase user UUID (set via Purchases.logIn).
  // Anonymous RevenueCat ids ($RCAnonymousID:...) cannot be mapped; ack + skip.
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(appUserId)) return new Response('ok (anonymous, skipped)', { status: 200 });

  // Unknown event types (TEST, experimental, future RC events) must not
  // mutate subscription state — an unrecognised type would otherwise map to
  // 'inactive' and could cancel a paying user's entitlement.
  if (!KNOWN_EVENTS.has(event.type)) return new Response('ok (unhandled event type)', { status: 200 });

  const eventAtMs = Number(event.event_timestamp_ms);
  if (!Number.isFinite(eventAtMs) || eventAtMs <= 0) {
    return new Response('Missing event timestamp', { status: 400 });
  }
  const eventAt = new Date(eventAtMs).toISOString();

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Ordering guard: RevenueCat retries and may deliver events out of order.
  // Skip the write when a newer-or-equal event was already applied, so a
  // delayed EXPIRATION cannot regress a later RENEWAL.
  const { data: existing, error: lookupError } = await supabase
    .from('subscriptions')
    .select('last_event_at')
    .eq('user_id', appUserId)
    .maybeSingle();
  if (lookupError) {
    console.error('subscriptions lookup failed', lookupError);
    return new Response('Database error', { status: 500 });
  }
  if (existing?.last_event_at && new Date(existing.last_event_at).getTime() >= eventAtMs) {
    return new Response('ok (stale or duplicate event)', { status: 200 });
  }

  const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms).toISOString() : null;

  const { error } = await supabase.from('subscriptions').upsert(
    {
      user_id: appUserId,
      entitlement: (event.entitlement_ids?.[0] as string | undefined) ?? 'premium',
      product_id: event.product_id ?? null,
      store: event.store ?? null,
      status: statusForEvent(event.type),
      expires_at: expiresAt,
      revenuecat_app_user_id: appUserId,
      last_event_type: event.type,
      last_event_at: eventAt,
    },
    { onConflict: 'user_id' },
  );

  if (error) {
    console.error('subscriptions upsert failed', error);
    return new Response('Database error', { status: 500 });
  }
  return new Response('ok', { status: 200 });
});
