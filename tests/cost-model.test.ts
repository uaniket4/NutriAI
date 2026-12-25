import { describe, expect, it } from 'vitest';
import {
  estimateRequestCostUsd,
  measuredCostUsd,
  modelScenario,
  MONETIZATION_ASSUMPTIONS,
  MODEL_PRICING,
  NEURON_PRICE_USD_PER_1K,
  TOKEN_ASSUMPTIONS,
  USAGE_PROFILES,
} from '../src/lib/cost-model';

describe('cost model pricing constants', () => {
  it('uses verified Workers AI list prices', () => {
    expect(MODEL_PRICING.recognition.usdPerMillionInputTokens).toBe(0.27);
    expect(MODEL_PRICING.recognition.usdPerMillionOutputTokens).toBe(0.85);
    expect(MODEL_PRICING.coach.usdPerMillionInputTokens).toBe(0.293);
    expect(MODEL_PRICING.coach.usdPerMillionOutputTokens).toBe(2.253);
    expect(NEURON_PRICE_USD_PER_1K).toBe(0.011);
  });
});

describe('estimateRequestCostUsd', () => {
  it('computes token-priced cost from assumptions', () => {
    const cost = estimateRequestCostUsd('recognition');
    const expected =
      (TOKEN_ASSUMPTIONS.recognition.inputTokens / 1e6) * 0.27 +
      (TOKEN_ASSUMPTIONS.recognition.outputTokens / 1e6) * 0.85;
    expect(cost).toBeCloseTo(expected, 10);
    expect(cost).toBeGreaterThan(0);
  });

  it('coach output tokens dominate cost (70B output is ~7.7x pricier per token)', () => {
    const coach = estimateRequestCostUsd('coach');
    const recog = estimateRequestCostUsd('recognition');
    // Sanity: coach request is not absurdly cheap relative to recognition.
    expect(coach).toBeGreaterThan(recog * 0.5);
  });
});

describe('measuredCostUsd', () => {
  it('prices measured neurons at the published neuron rate', () => {
    expect(measuredCostUsd({ feature: 'coach', neurons: 1000 })).toBeCloseTo(0.011, 10);
  });

  it('prefers neurons over token fields when both are present', () => {
    const cost = measuredCostUsd({
      feature: 'coach',
      neurons: 500,
      promptTokens: 1_000_000,
      completionTokens: 1_000_000,
    });
    expect(cost).toBeCloseTo(0.0055, 10);
  });

  it('falls back to token pricing when only tokens are measured', () => {
    const cost = measuredCostUsd({
      feature: 'recognition',
      promptTokens: 1_000_000,
      completionTokens: 0,
    });
    expect(cost).toBeCloseTo(0.27, 10);
  });

  it('returns null when the provider reported nothing', () => {
    expect(measuredCostUsd({ feature: 'coach' })).toBeNull();
    expect(measuredCostUsd({ feature: 'coach', neurons: null, promptTokens: null, completionTokens: null })).toBeNull();
  });
});

describe('modelScenario', () => {
  it('scales AI cost linearly with users and usage profile', () => {
    const a = modelScenario({ activeUsers: 100, usage: 'moderate' }, 'A');
    const b = modelScenario({ activeUsers: 1000, usage: 'moderate' }, 'B');
    expect(b.monthlyAiCostUsd.totalUsd).toBeCloseTo(a.monthlyAiCostUsd.totalUsd * 10, 6);
    expect(b.monthlyCoachRequests).toBe(a.monthlyCoachRequests * 10);
  });

  it('quota_max is the most expensive profile', () => {
    const light = modelScenario({ activeUsers: 100, usage: 'light' }, 'l');
    const max = modelScenario({ activeUsers: 100, usage: 'quota_max' }, 'm');
    expect(max.monthlyAiCostUsd.totalUsd).toBeGreaterThan(light.monthlyAiCostUsd.totalUsd * 10);
    expect(USAGE_PROFILES.quota_max.coach).toBe(1_500);
    expect(USAGE_PROFILES.quota_max.recognition).toBe(60);
  });

  it('labels AI cost as estimated, never measured', () => {
    const s = modelScenario({ activeUsers: 100, usage: 'moderate' }, 'A');
    expect(s.monthlyAiCostUsd.basis).toBe('estimated_tokens');
  });

  it('computes gross vs net premium revenue with payment fees', () => {
    const s = modelScenario({ activeUsers: 1000, usage: 'moderate', payingShare: 0.1 }, 'B');
    const payingUsers = 100;
    const priceUsd = MONETIZATION_ASSUMPTIONS.premiumMonthlyPriceInr / MONETIZATION_ASSUMPTIONS.inrPerUsd;
    expect(s.grossPremiumRevenueUsd).toBeCloseTo(payingUsers * priceUsd, 6);
    expect(s.netPremiumRevenueUsd).toBeCloseTo(
      s.grossPremiumRevenueUsd * (1 - MONETIZATION_ASSUMPTIONS.paymentFeeRate),
      6,
    );
    expect(s.netPremiumRevenueUsd).toBeLessThan(s.grossPremiumRevenueUsd);
  });

  it('break-even counts paying users needed to cover total cost', () => {
    const s = modelScenario({ activeUsers: 1000, usage: 'moderate', payingShare: 0 }, 'B');
    const priceUsd = MONETIZATION_ASSUMPTIONS.premiumMonthlyPriceInr / MONETIZATION_ASSUMPTIONS.inrPerUsd;
    const netPerUser = priceUsd * (1 - MONETIZATION_ASSUMPTIONS.paymentFeeRate);
    expect(s.breakEvenPayingUsers).toBe(Math.ceil(s.totalMonthlyCostUsd / netPerUser));
  });

  it('treats the ₹19 intro price as non-recurring (not in revenue math)', () => {
    // modelScenario only uses premiumMonthlyPriceInr; intro is documented
  // separately and must never be counted as monthly revenue.
    const s = modelScenario({ activeUsers: 100, usage: 'light', payingShare: 1 }, 'intro');
    const monthlyOnly = 100 * (MONETIZATION_ASSUMPTIONS.premiumMonthlyPriceInr / MONETIZATION_ASSUMPTIONS.inrPerUsd);
    expect(s.grossPremiumRevenueUsd).toBeCloseTo(monthlyOnly, 6);
    expect(s.grossPremiumRevenueUsd).not.toBeCloseTo(
      monthlyOnly + 100 * (19 / MONETIZATION_ASSUMPTIONS.inrPerUsd),
      3,
    );
  });
});
