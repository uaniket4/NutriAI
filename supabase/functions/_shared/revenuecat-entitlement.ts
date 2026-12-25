// Shared RevenueCat entitlement verification for Edge Functions.
// Used by revenuecat-webhook (TRANSFER events carry no entitlement fields)
// and sync-entitlement (purchase→webhook gap bridge).
// deno-lint-ignore-file no-explicit-any

export type PremiumEntitlementState = {
  /** 'none' = RevenueCat has no premium entitlement; 'error' = lookup failed. */
  status: 'active' | 'expired' | 'none' | 'error';
  /** Effective access-end timestamp (ISO), 'infinity' for a verified
   *  lifetime/non-expiring grant, or null for none. */
  expiresAt: string | null;
  productId: string | null;
  /** Mapped onto the subscriptions.store check constraint. */
  store: string | null;
};

const REVENUECAT_API = 'https://api.revenuecat.com/v1';
const ENTITLEMENT_ID = 'premium';

// RevenueCat store identifiers -> the subscriptions.store check constraint.
export function mapStore(store: unknown): string | null {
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

function laterIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/**
 * Resolves the current premium entitlement for a RevenueCat app user id
 * (the Supabase user UUID set via Purchases.logIn) directly from the
 * RevenueCat REST API — the authoritative source when a webhook payload is
 * incomplete (TRANSFER) or has not arrived yet (post-purchase sync).
 *
 * Access rules:
 *  - expires_date is the store-reported access-removal date; during a store
 *    billing grace period it already equals grace_period_expires_date, and
 *    we additionally take the later of the two defensively.
 *  - A refunded subscription (subscriptions[product].refunded_at set) never
 *    grants premium, regardless of dates.
 *  - A null effective expiry means a non-expiring (lifetime/promo) grant,
 *    reported as 'infinity' so subscriptions rows always carry a concrete
 *    access-end timestamp (enforced by subscriptions_granting_requires_expiry).
 */
export async function fetchPremiumEntitlement(
  secretApiKey: string,
  userId: string,
): Promise<PremiumEntitlementState> {
  let subscriber: any;
  try {
    const response = await fetch(
      `${REVENUECAT_API}/subscribers/${encodeURIComponent(userId)}`,
      { headers: { Authorization: `Bearer ${secretApiKey}` } },
    );
    if (response.status === 404) {
      return { status: 'none', expiresAt: null, productId: null, store: null };
    }
    if (!response.ok) {
      return { status: 'error', expiresAt: null, productId: null, store: null };
    }
    const body: any = await response.json();
    subscriber = body?.subscriber;
    if (!subscriber || typeof subscriber !== 'object') {
      return { status: 'error', expiresAt: null, productId: null, store: null };
    }
  } catch {
    return { status: 'error', expiresAt: null, productId: null, store: null };
  }

  const entitlement = subscriber.entitlements?.[ENTITLEMENT_ID];
  if (!entitlement || typeof entitlement !== 'object') {
    return { status: 'none', expiresAt: null, productId: null, store: null };
  }

  const productId = typeof entitlement.product_identifier === 'string'
    ? entitlement.product_identifier
    : null;
  const subscription = productId ? subscriber.subscriptions?.[productId] : null;
  const store = mapStore(subscription?.store);

  const expiresRaw = typeof entitlement.expires_date === 'string' ? entitlement.expires_date : null;
  const graceRaw = typeof entitlement.grace_period_expires_date === 'string'
    ? entitlement.grace_period_expires_date
    : null;
  const effectiveExpiry = laterIso(expiresRaw, graceRaw);
  const effectiveMs = effectiveExpiry ? Date.parse(effectiveExpiry) : null;

  const refundedRaw = typeof subscription?.refunded_at === 'string' ? subscription.refunded_at : null;
  const refunded = refundedRaw !== null;

  const isActive = !refunded && (effectiveMs === null || effectiveMs > Date.now());
  return {
    status: isActive ? 'active' : 'expired',
    // A refunded grant ends at the refund timestamp, not the period end.
    // A verified lifetime grant is 'infinity', never null.
    expiresAt: refunded
      ? refundedRaw
      : effectiveExpiry ?? (isActive ? 'infinity' : null),
    productId,
    store,
  };
}
