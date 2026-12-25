import { describe, expect, it } from 'vitest';

import {
  annualSavingsPercent,
  availabilityFor,
  FALLBACK_PLANS,
  hasPremiumEntitlement,
  INTRO_OFFER_FALLBACK,
  introOfferFromProduct,
  plansFromPackages,
  premiumExpiresAt,
} from '../src/features/premium/purchases-core';

describe('entitlement parsing', () => {
  it('detects an active premium entitlement', () => {
    const info = { entitlements: { active: { premium: { isActive: true, expirationDate: '2027-01-01T00:00:00Z' } } } };
    expect(hasPremiumEntitlement(info)).toBe(true);
    expect(premiumExpiresAt(info)).toBe('2027-01-01T00:00:00Z');
  });

  it('treats missing/inactive entitlements as free', () => {
    expect(hasPremiumEntitlement(null)).toBe(false);
    expect(hasPremiumEntitlement(undefined)).toBe(false);
    expect(hasPremiumEntitlement({ entitlements: { active: {} } })).toBe(false);
    expect(hasPremiumEntitlement({ entitlements: { active: { premium: { isActive: false } } } })).toBe(false);
    expect(premiumExpiresAt(null)).toBeNull();
  });
});

describe('plan mapping and fallback pricing', () => {
  it('returns placeholder plans when no packages are available', () => {
    expect(plansFromPackages(null)).toEqual(FALLBACK_PLANS);
    expect(plansFromPackages([]).every((plan) => plan.isFallback)).toBe(true);
  });

  it('prefers store prices and fills missing periods with fallbacks', () => {
    const plans = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149.00', price: 149, currencyCode: 'INR' } },
    ]);
    expect(plans[0]).toMatchObject({ period: 'monthly', priceString: '₹149.00', isFallback: false });
    expect(plans[1]).toMatchObject({ period: 'annual', priceString: '₹999', isFallback: true });
  });

  it('matches annual packages by product id and ignores unknown packages', () => {
    const plans = plansFromPackages([
      { identifier: 'custom', product: { identifier: 'nutritone_premium_annual', priceString: '₹999.00', price: 999, currencyCode: 'INR' } },
      { identifier: 'weekly', packageType: 'WEEKLY', product: { identifier: 'other', priceString: '₹49', price: 49 } },
    ]);
    expect(plans[1]).toMatchObject({ period: 'annual', price: 999, isFallback: false });
    expect(plans[0].isFallback).toBe(true);
  });

  it('computes annual savings against 12x monthly', () => {
    expect(annualSavingsPercent(FALLBACK_PLANS)).toBe(44);
    expect(annualSavingsPercent([{ ...FALLBACK_PLANS[0], price: null }, FALLBACK_PLANS[1]])).toBeNull();
  });
});

describe('confirmed pricing', () => {
  it('fallback plans match the confirmed ₹149/month and ₹999/year prices', () => {
    expect(FALLBACK_PLANS).toEqual([
      expect.objectContaining({ period: 'monthly', priceString: '₹149', price: 149, currencyCode: 'INR' }),
      expect.objectContaining({ period: 'annual', priceString: '₹999', price: 999, currencyCode: 'INR' }),
    ]);
  });

  it('confirmed intro offer is ₹19 for 2 days on the monthly plan only', () => {
    expect(INTRO_OFFER_FALLBACK).toMatchObject({
      priceString: '₹19',
      price: 19,
      currencyCode: 'INR',
      periodNumberOfUnits: 2,
      periodUnit: 'day',
      recurring: false,
    });
    const plans = plansFromPackages(null, 'android');
    expect(plans[0].introOffer).toEqual(INTRO_OFFER_FALLBACK);
    expect(plans[0].introOfferIsFallback).toBe(true);
    expect(plans[1].introOffer).toBeNull();
  });

  it('iOS fallback never advertises the ₹19 / 2-day intro', () => {
    const plans = plansFromPackages(null, 'ios');
    expect(plans[0].period).toBe('monthly');
    expect(plans[0].introOffer).toBeNull();
    expect(plans[0].introOfferIsFallback).toBe(false);
    expect(plans[0].priceString).toBe('₹149');
    expect(plans[1].introOffer).toBeNull();
  });

  it('iOS store monthly shows only a store-verified intro, never the Android fallback', () => {
    const withIntro = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149.00', price: 149, introPrice: { priceString: '₹19.00', price: 19, periodUnit: 'DAY', periodNumberOfUnits: 2 } } },
    ], 'ios');
    expect(withIntro[0].introOffer?.priceString).toBe('₹19.00');

    const withoutIntro = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149.00', price: 149 } },
    ], 'ios');
    expect(withoutIntro[0].introOffer).toBeNull();
    expect(withoutIntro[0].introOfferIsFallback).toBe(false);
  });

  it('Android store monthly without an intro phase does not fabricate ₹19', () => {
    const plans = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149.00', price: 149 } },
    ], 'android');
    expect(plans[0].introOffer).toBeNull();
  });

  it('missing monthly product stays a non-purchasable fallback while annual loads', () => {
    const plans = plansFromPackages([
      { identifier: '$rc_annual', packageType: 'ANNUAL', product: { identifier: 'nutritone_premium_annual', priceString: '₹999.00', price: 999 } },
    ], 'android');
    expect(plans[0]).toMatchObject({ period: 'monthly', isFallback: true, productId: 'nutritone_premium_monthly' });
    expect(plans[1]).toMatchObject({ period: 'annual', isFallback: false });
  });

  it('never attaches an intro offer to the annual plan', () => {
    const plans = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149', price: 149 } },
      { identifier: '$rc_annual', packageType: 'ANNUAL', product: { identifier: 'nutritone_premium_annual', priceString: '₹999', price: 999, introPrice: { priceString: '₹19', price: 19, periodUnit: 'DAY', periodNumberOfUnits: 2 } } },
    ]);
    expect(plans[1].introOffer).toBeNull();
    expect(plans[1].introOfferIsFallback).toBe(false);
  });

  it('reads the intro phase from product.introPrice', () => {
    const intro = introOfferFromProduct({
      identifier: 'nutritone_premium_monthly',
      priceString: '₹149.00',
      introPrice: { priceString: '₹19.00', price: 19, periodUnit: 'DAY', periodNumberOfUnits: 2 },
    });
    expect(intro).toMatchObject({ priceString: '₹19.00', price: 19, periodUnit: 'day', periodNumberOfUnits: 2 });
  });

  it('reads a single-payment intro phase from Google Play subscription options', () => {
    const intro = introOfferFromProduct({
      identifier: 'nutritone_premium_monthly',
      priceString: '₹149.00',
      subscriptionOptions: [
        { isBasePlan: true, pricingPhases: [{ offerPaymentMode: null, recurrenceMode: 'INFINITE_RECURRING', price: { formatted: '₹149.00', amountMicros: 149000000 } }] },
        {
          isBasePlan: false,
          pricingPhases: [
            { offerPaymentMode: 'SINGLE_PAYMENT', recurrenceMode: 'NON_RECURRING', billingPeriod: { unit: 'DAY', value: 2 }, price: { formatted: '₹19.00', amountMicros: 19000000, currencyCode: 'INR' } },
            { offerPaymentMode: null, recurrenceMode: 'INFINITE_RECURRING', billingPeriod: { unit: 'MONTH', value: 1 }, price: { formatted: '₹149.00', amountMicros: 149000000 } },
          ],
        },
      ],
    });
    expect(intro).toMatchObject({ priceString: '₹19.00', price: 19, periodUnit: 'day', periodNumberOfUnits: 2, recurring: false });
  });

  it('returns null intro when the product has no intro phase', () => {
    expect(introOfferFromProduct({ identifier: 'x', priceString: '₹999' })).toBeNull();
  });

  it('annual savings compare annual vs 12x monthly, never vs the ₹19 intro', () => {
    const plans = plansFromPackages(null);
    expect(annualSavingsPercent(plans)).toBe(44);
    // Even if the intro price leaked into monthly.price it must not —
    // monthly.price is the recurring ₹149.
    expect(plans[0].price).toBe(149);
    expect(plans[0].introOffer?.price).toBe(19);
  });
});

describe('availability (no-key behaviour)', () => {
  it('is unavailable without a key or on unsupported platforms', () => {
    expect(availabilityFor('ios', undefined)).toEqual({ status: 'unavailable', reason: 'missing-key' });
    expect(availabilityFor('android', '  ')).toEqual({ status: 'unavailable', reason: 'missing-key' });
    expect(availabilityFor('web', 'key')).toEqual({ status: 'unavailable', reason: 'unsupported-platform' });
  });

  it('is ready on iOS/Android with a key', () => {
    expect(availabilityFor('ios', 'appl_xxx')).toEqual({ status: 'ready' });
    expect(availabilityFor('android', 'goog_xxx')).toEqual({ status: 'ready' });
  });
});
