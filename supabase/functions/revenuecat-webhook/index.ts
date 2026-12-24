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

function statusForEvent(type: string): string {
  if (ACTIVE_EVENTS.has(type)) return 'active';
  if (CANCELLED_EVENTS.has(type)) return 'cancelled'; // still active until expires_at
  if (BILLING_EVENTS.has(type)) return 'billing_issue';
  if (INACTIVE_EVENTS.has(type)) return 'expired';
  return 'inactive';
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  if (!secret || req.headers.get('authorization') !== secret) {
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

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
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
    },
    { onConflict: 'user_id' },
  );

  if (error) {
    console.error('subscriptions upsert failed', error);
    return new Response('Database error', { status: 500 });
  }
  return new Response('ok', { status: 200 });
});
