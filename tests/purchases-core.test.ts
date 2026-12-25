import { describe, expect, it } from 'vitest';

import {
  annualSavingsPercent,
  availabilityFor,
  FALLBACK_PLANS,
  hasPremiumEntitlement,
  plansFromPackages,
  premiumExpiresAt,
  TRIAL_OFFER,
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

  it('trial offer is ₹19 for 2 days with no store product until billing is confirmed', () => {
    expect(TRIAL_OFFER).toMatchObject({
      priceString: '₹19',
      price: 19,
      currencyCode: 'INR',
      durationDays: 2,
      productId: null,
    });
  });

  it('store packages never produce a trial plan', () => {
    const plans = plansFromPackages([
      { identifier: '$rc_monthly', packageType: 'MONTHLY', product: { identifier: 'nutritone_premium_monthly', priceString: '₹149', price: 149 } },
      { identifier: '$rc_annual', packageType: 'ANNUAL', product: { identifier: 'nutritone_premium_annual', priceString: '₹999', price: 999 } },
    ]);
    expect(plans.map((plan) => plan.period)).toEqual(['monthly', 'annual']);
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
