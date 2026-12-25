// Syncs the caller's RevenueCat entitlement into public.subscriptions so a
// new buyer is not stuck on Free limits while the RevenueCat webhook is in
// flight. The user ID comes only from the verified JWT — the request body is
// never read. Deploy: supabase functions deploy sync-entitlement
// Secrets: supabase secrets set REVENUECAT_SECRET_API_KEY=... (RevenueCat
// secret API key, server-side only — never EXPO_PUBLIC_*).
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const REVENUECAT_API = 'https://api.revenuecat.com/v1';
const ENTITLEMENT_ID = 'premium';
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// RevenueCat store identifiers -> the subscriptions.store check constraint.
function mapStore(store: unknown): string | null {
  if (typeof store !== 'string') return null;
  switch (store) {
    case 'app_store':
    case 'mac_app_store':
      return 'APP_STORE';
    case 'play_store':
      return 'PLAY_STORE';
    case 'stripe':
      return 'STRIPE';
    case 'promotional':
      return 'PROMOTIONAL';
    default:
      return 'OTHER';
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: { code: 'INVALID_REQUEST', message: 'Use POST.' } }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const revenueCatSecret = Deno.env.get('REVENUECAT_SECRET_API_KEY');
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey || !revenueCatSecret) {
    return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Entitlement sync is not configured.' } }, 503);
  }

  const authorization = req.headers.get('authorization');
  const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearerToken) {
    return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Sign in first.' } }, 401);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${bearerToken}` } },
  });
  const { data: userData, error: authError } = await supabase.auth.getUser(bearerToken);
  if (authError || !userData.user) {
    return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Your session expired. Sign in again.' } }, 401);
  }
  // The only identity used below — never a client-supplied user id.
  const userId = userData.user.id;

  let subscriber: any;
  try {
    const response = await fetch(`${REVENUECAT_API}/subscribers/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${revenueCatSecret}` },
    });
    if (response.status === 404) {
      // RevenueCat has never seen this app user id: nothing to sync.
      return jsonResponse({ premium: false, expires_at: null }, 200);
    }
    if (!response.ok) {
      return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not verify the subscription right now.' } }, 503);
    }
    const body: any = await response.json();
    subscriber = body?.subscriber;
    if (!subscriber || typeof subscriber !== 'object') {
      return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not verify the subscription right now.' } }, 503);
    }
  } catch {
    return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not verify the subscription right now.' } }, 503);
  }

  const entitlement = subscriber.entitlements?.[ENTITLEMENT_ID];
  const expiresAtRaw = typeof entitlement?.expires_date === 'string' ? entitlement.expires_date : null;
  const expiresAtMs = expiresAtRaw ? Date.parse(expiresAtRaw) : null;
  // A null expires_date means a non-expiring (lifetime/promotional) grant.
  const isActive = entitlement != null && (expiresAtMs === null || expiresAtMs > Date.now());
  const productId = typeof entitlement?.product_identifier === 'string' ? entitlement.product_identifier : null;
  const store = productId ? mapStore(subscriber.subscriptions?.[productId]?.store) : null;

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (!entitlement) {
    // No premium entitlement at RevenueCat. Revoke a stale mirror row if one
    // exists (e.g. a missed EXPIRATION webhook), but do not create rows for
    // users who never subscribed.
    const { data: existing } = await serviceClient
      .from('subscriptions')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (existing) {
      const { error } = await serviceClient.from('subscriptions').upsert(
        {
          user_id: userId,
          entitlement: ENTITLEMENT_ID,
          product_id: null,
          store: null,
          status: 'expired',
          expires_at: null,
          revenuecat_app_user_id: userId,
          last_event_type: 'CLIENT_SYNC',
          last_event_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      if (error) {
        return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not update the subscription.' } }, 503);
      }
    }
    return jsonResponse({ premium: false, expires_at: null }, 200);
  }

  const { error } = await serviceClient.from('subscriptions').upsert(
    {
      user_id: userId,
      entitlement: ENTITLEMENT_ID,
      product_id: productId,
      store,
      status: isActive ? 'active' : 'expired',
      expires_at: expiresAtRaw,
      revenuecat_app_user_id: userId,
      last_event_type: 'CLIENT_SYNC',
      last_event_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) {
    return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not update the subscription.' } }, 503);
  }

  return jsonResponse({ premium: isActive, expires_at: expiresAtRaw }, 200);
});
