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

/**
 * An introductory pricing PHASE of a subscription — e.g. ₹19 for 2 days,
 * then the regular ₹149/month. This is never a standalone product.
 */
export type IntroOffer = {
  priceString: string;
  price: number | null;
  currencyCode: string | null;
  /** Length of the intro period, e.g. 2. */
  periodNumberOfUnits: number | null;
  /** Unit of the intro period: 'day' | 'week' | 'month' | 'year'. */
  periodUnit: 'day' | 'week' | 'month' | 'year' | null;
  /** True when the intro price repeats for several periods (pay-as-you-go
   *  style); false for a single upfront payment covering the period. */
  recurring: boolean;
};

/**
 * Confirmed intro offer on the MONTHLY plan: ₹19 for 2 days, then
 * ₹149/month automatic renewal. Used as the display fallback until store
 * pricing loads, and as the expected shape when parsing store products.
 */
export const INTRO_OFFER_FALLBACK: IntroOffer = {
  priceString: '₹19',
  price: 19,
  currencyCode: 'INR',
  periodNumberOfUnits: 2,
  periodUnit: 'day',
  recurring: false,
};

export type Plan = {
  period: PlanPeriod;
  productId: string;
  /** Regular recurring price string from the store, e.g. "₹149.00". */
  priceString: string;
  /** Numeric recurring price in the store currency, when known. */
  price: number | null;
  currencyCode: string | null;
  /** True when this is a placeholder shown before store products load. */
  isFallback: boolean;
  /** Introductory phase (monthly only). Null for annual — the ₹19 offer
   *  must never attach to the annual plan. */
  introOffer: IntroOffer | null;
  /** True when introOffer is the confirmed fallback, not store data. */
  introOfferIsFallback: boolean;
};

/**
 * Fallback prices shown only until RevenueCat offerings load (or in
 * dev/Expo Go where purchases are unavailable).
 * Confirmed pricing: ₹149/month, ₹999/year.
 */
export const FALLBACK_PLANS: Plan[] = [
  {
    period: 'monthly',
    productId: PRODUCT_IDS.monthly,
    priceString: '₹149',
    price: 149,
    currencyCode: 'INR',
    isFallback: true,
    introOffer: INTRO_OFFER_FALLBACK,
    introOfferIsFallback: true,
  },
  {
    period: 'annual',
    productId: PRODUCT_IDS.annual,
    priceString: '₹999',
    price: 999,
    currencyCode: 'INR',
    isFallback: true,
    introOffer: null,
    introOfferIsFallback: false,
  },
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

/** Minimal shape of a RevenueCat intro price we depend on. */
export type IntroPriceLike = {
  price?: number;
  priceString?: string;
  periodUnit?: string;
  periodNumberOfUnits?: number;
};

/** Minimal shape of a Google Play pricing phase we depend on. */
export type PricingPhaseLike = {
  offerPaymentMode?: string | null;
  recurrenceMode?: string | number | null;
  billingCycleCount?: number | null;
  billingPeriod?: { unit?: string; value?: number } | null;
  price?: { formatted?: string; amountMicros?: number; currencyCode?: string } | null;
};

/** Minimal shape of a Google Play subscription option we depend on. */
export type SubscriptionOptionLike = {
  isBasePlan?: boolean;
  pricingPhases?: PricingPhaseLike[];
};

/** Minimal shape of a RevenueCat package we depend on. */
export type PackageLike = {
  identifier: string;
  packageType?: string;
  product: {
    identifier: string;
    priceString: string;
    price?: number;
    currencyCode?: string;
    introPrice?: IntroPriceLike | null;
    subscriptionOptions?: SubscriptionOptionLike[] | null;
    defaultOption?: SubscriptionOptionLike | null;
  };
};

export function periodForPackage(pkg: PackageLike): PlanPeriod | null {
  const type = (pkg.packageType ?? '').toUpperCase();
  if (type === 'MONTHLY' || pkg.identifier === '$rc_monthly' || pkg.product.identifier === PRODUCT_IDS.monthly) return 'monthly';
  if (type === 'ANNUAL' || pkg.identifier === '$rc_annual' || pkg.product.identifier === PRODUCT_IDS.annual) return 'annual';
  return null;
}

const PERIOD_UNITS = new Set(['day', 'week', 'month', 'year']);

function toPeriodUnit(unit: string | null | undefined): IntroOffer['periodUnit'] {
  const normalized = (unit ?? '').toLowerCase();
  return PERIOD_UNITS.has(normalized) ? (normalized as IntroOffer['periodUnit']) : null;
}

/**
 * Extract the introductory phase from a store product.
 * Sources, in order:
 *  1. `product.introPrice` — populated by RevenueCat for intro offers
 *     (StoreKit introductory offers; Play offer phases surfaced by RC).
 *  2. Google Play `subscriptionOptions`/`defaultOption` pricing phases —
 *     a leading SINGLE_PAYMENT / NON_RECURRING / FINITE_RECURRING phase
 *     cheaper than the recurring price is an intro phase.
 * Returns null when the product has no intro phase (e.g. annual).
 */
export function introOfferFromProduct(product: PackageLike['product']): IntroOffer | null {
  const intro = product.introPrice;
  if (intro?.priceString) {
    return {
      priceString: intro.priceString,
      price: typeof intro.price === 'number' ? intro.price : null,
      currencyCode: null,
      periodNumberOfUnits: typeof intro.periodNumberOfUnits === 'number' ? intro.periodNumberOfUnits : null,
      periodUnit: toPeriodUnit(intro.periodUnit),
      recurring: false,
    };
  }

  const options = [...(product.subscriptionOptions ?? []), ...(product.defaultOption ? [product.defaultOption] : [])];
  for (const option of options) {
    if (option.isBasePlan) continue;
    const phase = option.pricingPhases?.[0];
    if (!phase?.price?.formatted) continue;
    const isIntroPhase =
      phase.offerPaymentMode === 'SINGLE_PAYMENT' ||
      phase.offerPaymentMode === 'DISCOUNTED_RECURRING_PAYMENT' ||
      phase.recurrenceMode === 'NON_RECURRING' ||
      phase.recurrenceMode === 3 ||
      phase.recurrenceMode === 'FINITE_RECURRING' ||
      phase.recurrenceMode === 2;
    if (!isIntroPhase) continue;
    const recurring =
      phase.offerPaymentMode === 'DISCOUNTED_RECURRING_PAYMENT' ||
      phase.recurrenceMode === 'FINITE_RECURRING' ||
      phase.recurrenceMode === 2;
    const micros = phase.price.amountMicros;
    return {
      priceString: phase.price.formatted,
      price: typeof micros === 'number' ? micros / 1_000_000 : null,
      currencyCode: phase.price.currencyCode ?? null,
      periodNumberOfUnits: phase.billingPeriod?.value ?? null,
      periodUnit: toPeriodUnit(phase.billingPeriod?.unit),
      recurring,
    };
  }
  return null;
}

/**
 * Fallback plans for the current platform. Identical to FALLBACK_PLANS on
 * Android; on iOS the monthly plan carries NO intro offer because Apple
 * introductory offers cannot express a ₹19 / 2-day paid phase — showing it
 * would advertise a purchase Apple cannot deliver.
 */
export function fallbackPlansFor(platform: string): Plan[] {
  if (platform !== 'ios') return FALLBACK_PLANS;
  return FALLBACK_PLANS.map((plan) =>
    plan.period === 'monthly' ? { ...plan, introOffer: null, introOfferIsFallback: false } : plan,
  );
}

/**
 * Map store packages to display plans, filling any missing period with the
 * platform-appropriate fallback so the paywall always renders both options.
 * The intro offer attaches to monthly only — never to annual — and only
 * from verified store data or the platform fallback, never fabricated.
 */
export function plansFromPackages(packages: PackageLike[] | null | undefined, platform = 'android'): Plan[] {
  const byPeriod = new Map<PlanPeriod, Plan>();
  for (const pkg of packages ?? []) {
    const period = periodForPackage(pkg);
    if (!period || byPeriod.has(period)) continue;
    const storeIntro = period === 'monthly' ? introOfferFromProduct(pkg.product) : null;
    byPeriod.set(period, {
      period,
      productId: pkg.product.identifier,
      priceString: pkg.product.priceString,
      price: typeof pkg.product.price === 'number' ? pkg.product.price : null,
      currencyCode: pkg.product.currencyCode ?? null,
      isFallback: false,
      // Only real store intro phases attach to store-loaded plans — never
      // fabricate a ₹19 offer the store can't deliver. The confirmed
      // fallback intro lives on FALLBACK_PLANS (dev/unconfigured mode).
      introOffer: period === 'monthly' ? storeIntro : null,
      introOfferIsFallback: false,
    });
  }
  return fallbackPlansFor(platform).map((fallback) => byPeriod.get(fallback.period) ?? fallback);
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
