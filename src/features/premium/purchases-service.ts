import { Platform } from 'react-native';
import type PurchasesType from 'react-native-purchases';
import type { CustomerInfo, PurchasesPackage } from 'react-native-purchases';

import { requireSupabase } from '@/lib/supabase';

import {
  availabilityFor,
  hasPremiumEntitlement,
  plansFromPackages,
  premiumExpiresAt,
  type PackageLike,
  type Plan,
  type PurchasesAvailability,
} from './purchases-core';

/**
 * RevenueCat wrapper. Native module is required lazily inside try/catch so
 * the app still runs in Expo Go / web / without API keys (dev-mode state).
 * Keys come from env — never hardcode real keys:
 *   EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
 */

type PurchasesModule = typeof PurchasesType;

let purchases: PurchasesModule | null = null;
let configured = false;
let availability: PurchasesAvailability = availabilityFor(Platform.OS, apiKeyForPlatform());

function apiKeyForPlatform(): string | undefined {
  return Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    : Platform.OS === 'android'
      ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
      : undefined;
}

function loadModule(): PurchasesModule | null {
  if (purchases) return purchases;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    purchases = (require('react-native-purchases') as { default: PurchasesModule }).default;
    return purchases;
  } catch {
    availability = { status: 'unavailable', reason: 'native-module-missing' };
    return null;
  }
}

export function getPurchasesAvailability(): PurchasesAvailability {
  return availability;
}

export function isPurchasesReady(): boolean {
  return availability.status === 'ready' && configured;
}

/** Configure RevenueCat once; identifies the user with their Supabase id. */
export async function configurePurchases(supabaseUserId?: string | null): Promise<PurchasesAvailability> {
  availability = availabilityFor(Platform.OS, apiKeyForPlatform());
  if (availability.status !== 'ready') return availability;
  const mod = loadModule();
  if (!mod) return availability;
  if (!configured) {
    mod.configure({ apiKey: apiKeyForPlatform() as string, appUserID: supabaseUserId ?? undefined });
    configured = true;
  } else if (supabaseUserId) {
    await mod.logIn(supabaseUserId);
  }
  return availability;
}

export async function identifyPurchasesUser(supabaseUserId: string): Promise<void> {
  if (!isPurchasesReady()) return;
  await loadModule()?.logIn(supabaseUserId);
}

export async function signOutPurchasesUser(): Promise<void> {
  if (!isPurchasesReady()) return;
  try {
    await loadModule()?.logOut();
  } catch {
    // Anonymous users cannot log out; ignore.
  }
}

export type PremiumState = { isPremium: boolean; expiresAt: string | null };

export function premiumStateFromCustomerInfo(info: CustomerInfo | null | undefined): PremiumState {
  return { isPremium: hasPremiumEntitlement(info), expiresAt: premiumExpiresAt(info) };
}

export async function fetchPremiumState(): Promise<PremiumState> {
  if (!isPurchasesReady()) return { isPremium: false, expiresAt: null };
  const info = await loadModule()?.getCustomerInfo();
  return premiumStateFromCustomerInfo(info);
}

/**
 * Server-truth entitlement check via the is_premium() RPC — the same
 * predicate the quota functions enforce. Returns null when it cannot be
 * resolved (signed out, offline, RPC missing) so callers can fall back to
 * the RevenueCat state.
 */
export async function fetchServerPremiumState(): Promise<PremiumState | null> {
  try {
    const { data: sessionData } = await requireSupabase().auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return null;
    const { data, error } = await requireSupabase().rpc('is_premium', { p_user_id: userId });
    if (error || typeof data !== 'boolean') return null;
    return { isPremium: data, expiresAt: null };
  } catch {
    return null;
  }
}

export type OfferingPlans = { plans: Plan[]; packages: PurchasesPackage[] };

export async function fetchPlans(): Promise<OfferingPlans> {
  if (!isPurchasesReady()) return { plans: plansFromPackages(null, Platform.OS), packages: [] };
  const offerings = await loadModule()?.getOfferings();
  const current = offerings?.current ?? null;
  const packages = (current?.availablePackages ?? []) as PurchasesPackage[];
  return { plans: plansFromPackages(packages as unknown as PackageLike[], Platform.OS), packages };
}

export type EntitlementSync = { premium: boolean; expiresAt: string | null };

// subscriptions.expires_at is a timestamptz; lifetime grants are stored as
// 'infinity', which is not a displayable date — normalize it to null.
function syncExpiresAt(value: unknown): string | null {
  return typeof value === 'string' && value !== 'infinity' ? value : null;
}

/**
 * Asks the sync-entitlement Edge Function to mirror the latest RevenueCat
 * entitlement into public.subscriptions immediately, bridging the gap
 * between a completed purchase and the RevenueCat webhook. The user id is
 * taken from the verified JWT server-side; failures are non-fatal — the
 * webhook remains the authoritative path.
 */
export async function syncEntitlement(): Promise<EntitlementSync | null> {
  try {
    const { data, error } = await requireSupabase().functions.invoke<EntitlementSync>('sync-entitlement', {
      method: 'POST',
    });
    if (error || !data || typeof data.premium !== 'boolean') return null;
    // The edge function returns snake_case expires_at.
    const rawExpiry = (data as { expires_at?: unknown; expiresAt?: unknown }).expires_at
      ?? (data as { expiresAt?: unknown }).expiresAt;
    return { premium: data.premium, expiresAt: syncExpiresAt(rawExpiry) };
  } catch {
    return null;
  }
}

export async function purchasePlan(pkg: PurchasesPackage): Promise<PremiumState> {
  const mod = loadModule();
  if (!mod || !isPurchasesReady()) throw new Error('Purchases are not available in this build yet.');
  const { customerInfo } = await mod.purchasePackage(pkg);
  await syncEntitlement();
  return premiumStateFromCustomerInfo(customerInfo);
}

export async function restorePurchases(): Promise<PremiumState> {
  const mod = loadModule();
  if (!mod || !isPurchasesReady()) throw new Error('Purchases are not available in this build yet.');
  const info = await mod.restorePurchases();
  await syncEntitlement();
  return premiumStateFromCustomerInfo(info);
}

/** Subscribe to entitlement changes; returns an unsubscribe function. */
export function onCustomerInfoUpdate(listener: (state: PremiumState) => void): () => void {
  const mod = loadModule();
  if (!mod || !isPurchasesReady()) return () => undefined;
  const handler = (info: CustomerInfo) => listener(premiumStateFromCustomerInfo(info));
  mod.addCustomerInfoUpdateListener(handler);
  return () => mod.removeCustomerInfoUpdateListener(handler);
}

export function isUserCancelledPurchase(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'userCancelled' in error && (error as { userCancelled?: boolean }).userCancelled);
}
