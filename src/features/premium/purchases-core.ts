/**
 * Pure, unit-testable subscription logic. No native imports here so vitest
 * can cover entitlement parsing, plan mapping and fallback pricing.
 */

export const PREMIUM_ENTITLEMENT = 'premium';
export const DEFAULT_OFFERING = 'default';
export const PRODUCT_IDS = {
  monthly: 'nutritone_premium_monthly',
  annual: 'nutritone_premium_annual',
} as const;

export type PlanPeriod = 'monthly' | 'annual';

export type Plan = {
  period: PlanPeriod;
  productId: string;
  /** Localised price string from the store, e.g. "₹149.00". */
  priceString: string;
  /** Numeric price in the store currency, when known. */
  price: number | null;
  currencyCode: string | null;
  /** True when this is a placeholder shown before store products load. */
  isFallback: boolean;
};

/**
 * PLACEHOLDER prices shown only until RevenueCat offerings load (or in
 * dev/Expo Go where purchases are unavailable).
 * TODO(Aniket): confirm final pricing before launch — ₹149/month, ₹999/year
 * are proposals, not confirmed prices.
 */
export const FALLBACK_PLANS: Plan[] = [
  { period: 'monthly', productId: PRODUCT_IDS.monthly, priceString: '₹149', price: 149, currencyCode: 'INR', isFallback: true },
  { period: 'annual', productId: PRODUCT_IDS.annual, priceString: '₹999', price: 999, currencyCode: 'INR', isFallback: true },
];

/** Minimal shape of RevenueCat CustomerInfo we depend on. */
export type CustomerInfoLike = {
  entitlements?: {
    active?: Record<string, { isActive?: boolean; expirationDate?: string | null } | undefined>;
  };
} | null | undefined;

export function hasPremiumEntitlement(info: CustomerInfoLike): boolean {
  const entitlement = info?.entitlements?.active?.[PREMIUM_ENTITLEMENT];
  return Boolean(entitlement?.isActive);
}

export function premiumExpiresAt(info: CustomerInfoLike): string | null {
  return info?.entitlements?.active?.[PREMIUM_ENTITLEMENT]?.expirationDate ?? null;
}

/** Minimal shape of a RevenueCat package we depend on. */
export type PackageLike = {
  identifier: string;
  packageType?: string;
  product: {
    identifier: string;
    priceString: string;
    price?: number;
    currencyCode?: string;
  };
};

export function periodForPackage(pkg: PackageLike): PlanPeriod | null {
  const type = (pkg.packageType ?? '').toUpperCase();
  if (type === 'MONTHLY' || pkg.identifier === '$rc_monthly' || pkg.product.identifier === PRODUCT_IDS.monthly) return 'monthly';
  if (type === 'ANNUAL' || pkg.identifier === '$rc_annual' || pkg.product.identifier === PRODUCT_IDS.annual) return 'annual';
  return null;
}

/**
 * Map store packages to display plans, filling any missing period with the
 * fallback placeholder so the paywall always renders both options.
 */
export function plansFromPackages(packages: PackageLike[] | null | undefined): Plan[] {
  const byPeriod = new Map<PlanPeriod, Plan>();
  for (const pkg of packages ?? []) {
    const period = periodForPackage(pkg);
    if (!period || byPeriod.has(period)) continue;
    byPeriod.set(period, {
      period,
      productId: pkg.product.identifier,
      priceString: pkg.product.priceString,
      price: typeof pkg.product.price === 'number' ? pkg.product.price : null,
      currencyCode: pkg.product.currencyCode ?? null,
      isFallback: false,
    });
  }
  return FALLBACK_PLANS.map((fallback) => byPeriod.get(fallback.period) ?? fallback);
}

/** "Save 44%" style badge for annual vs 12x monthly; null when unknown. */
export function annualSavingsPercent(plans: Plan[]): number | null {
  const monthly = plans.find((p) => p.period === 'monthly');
  const annual = plans.find((p) => p.period === 'annual');
  if (!monthly?.price || !annual?.price) return null;
  const percent = Math.round((1 - annual.price / (monthly.price * 12)) * 100);
  return percent > 0 ? percent : null;
}

export type PurchasesAvailability =
  | { status: 'ready' }
  | { status: 'unavailable'; reason: 'missing-key' | 'unsupported-platform' | 'native-module-missing' };

export function availabilityFor(platform: string, apiKey: string | undefined | null): PurchasesAvailability {
  if (platform !== 'ios' && platform !== 'android') return { status: 'unavailable', reason: 'unsupported-platform' };
  if (!apiKey || !apiKey.trim()) return { status: 'unavailable', reason: 'missing-key' };
  return { status: 'ready' };
}
