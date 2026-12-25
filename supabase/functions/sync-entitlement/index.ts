// Syncs the caller's RevenueCat entitlement into public.subscriptions so a
// new buyer is not stuck on Free limits while the RevenueCat webhook is in
// flight. The user ID comes only from the verified JWT — the request body is
// never read. Deploy: supabase functions deploy sync-entitlement
// Secrets: supabase secrets set REVENUECAT_SECRET_API_KEY=... (RevenueCat
// secret API key, server-side only — never EXPO_PUBLIC_*).
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

import { fetchPremiumEntitlement } from '../_shared/revenuecat-entitlement.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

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

  // The RevenueCat REST API is queried live, so the mirrored state always
  // reflects RC's current truth. last_event_at is stamped with the write
  // time: any webhook event recorded before this sync is already reflected
  // in the API response and may safely be skipped as stale by the ordering
  // guard; events recorded after it carry a newer timestamp and still apply.
  const state = await fetchPremiumEntitlement(revenueCatSecret, userId);
  if (state.status === 'error') {
    return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not verify the subscription right now.' } }, 503);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (state.status === 'none') {
    // RevenueCat has never seen a premium entitlement for this user. Revoke
    // a stale mirror row if one exists (e.g. a missed EXPIRATION webhook),
    // but do not create rows for users who never subscribed.
    const { data: existing } = await serviceClient
      .from('subscriptions')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (!existing) {
      return jsonResponse({ premium: false, expires_at: null }, 200);
    }
    const { error } = await serviceClient.from('subscriptions').upsert(
      {
        user_id: userId,
        entitlement: 'premium',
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
    return jsonResponse({ premium: false, expires_at: null }, 200);
  }

  const { error } = await serviceClient.from('subscriptions').upsert(
    {
      user_id: userId,
      entitlement: 'premium',
      product_id: state.productId,
      store: state.store,
      status: state.status === 'active' ? 'active' : 'expired',
      expires_at: state.expiresAt,
      revenuecat_app_user_id: userId,
      last_event_type: 'CLIENT_SYNC',
      last_event_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) {
    return jsonResponse({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'Could not update the subscription.' } }, 503);
  }

  return jsonResponse({ premium: state.status === 'active', expires_at: state.expiresAt }, 200);
});
