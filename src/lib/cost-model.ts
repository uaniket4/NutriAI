// NutriTone AI cost model — Sprint 7 Phase 6.
//
// IMPORTANT — what is real vs estimated:
//   * MODEL_PRICING values are VERIFIED provider list prices (Cloudflare
//     Workers AI pricing page, checked 2026-12). They are not measurements.
//   * TOKEN_ASSUMPTIONS are EDITABLE estimates of tokens per request. They are
//     NOT provider-reported usage. When Workers AI returns usage.neurons /
//     token counts, prefer the measured path (measuredCostUsd) and treat these
//     numbers only as a fallback.
//   * INFRA assumptions are plan-level estimates, not invoices.
// This module is a financial model only — it is never used for quota
// enforcement, which stays server-side and fail-closed.

export type AiFeature = 'coach' | 'recognition';

export const MODEL_PRICING = {
  coach: {
    modelId: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    usdPerMillionInputTokens: 0.293,
    usdPerMillionOutputTokens: 2.253,
    neuronsPerMillionInputTokens: 26_668,
    neuronsPerMillionOutputTokens: 204_805,
  },
  recognition: {
    modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
    usdPerMillionInputTokens: 0.27,
    usdPerMillionOutputTokens: 0.85,
    neuronsPerMillionInputTokens: 24_545,
    neuronsPerMillionOutputTokens: 77_273,
  },
} as const;

// Workers AI bills in neurons at $0.011 per 1,000 neurons (paid plan, above
// the 10,000-neuron/day free allocation). Token prices above are the
// token-denominated equivalent shown on the same pricing page.
export const NEURON_PRICE_USD_PER_1K = 0.011;

// EDITABLE ASSUMPTIONS — token estimates per request. Calibrate against the
// provider_prompt_tokens / provider_completion_tokens columns once real
// usage metadata is observed in food_recognition_usage_events /
// coach_usage_events.
export const TOKEN_ASSUMPTIONS: Record<AiFeature, { inputTokens: number; outputTokens: number }> = {
  // Scout sees one compressed meal photo plus the recognition prompt; output
  // is a bounded JSON array (max_tokens 2048, typically far less).
  recognition: { inputTokens: 2_500, outputTokens: 600 },
  // Coach sees system prompt + ~7 days of meals + history; output capped at
  // 500 tokens.
  coach: { inputTokens: 3_500, outputTokens: 350 },
};

// EDITABLE ASSUMPTIONS — fixed monthly infrastructure, USD.
export const INFRA_ASSUMPTIONS_USD_PER_MONTH = {
  // Supabase Pro plan base + modest compute for beta scale.
  supabasePro: 25,
  // Workers Paid plan base (required once the 10k neurons/day free
  // allocation is exceeded).
  workersPaid: 5,
  // Domain, monitoring/log drains, misc.
  misc: 10,
};

// EDITABLE ASSUMPTIONS — monetisation.
export const MONETIZATION_ASSUMPTIONS = {
  inrPerUsd: 88,
  premiumMonthlyPriceInr: 149,
  // ₹19 / 2-day intro phase of the monthly subscription — confirmed to
  // auto-renew at premiumMonthlyPriceInr. The intro payment itself is not
  // recurring revenue and is excluded from revenue math.
  introPriceInr: 19,
  paymentFeeRate: 0.02, // ~2% store payment processing assumption
};

export type UsageProfile = 'light' | 'moderate' | 'heavy' | 'quota_max';

// Monthly request volumes per active user. 'quota_max' assumes a user who
// exhausts the daily limits every day (coach 50/day, recognition 2/day) —
// the worst case the quota system permits.
export const USAGE_PROFILES: Record<UsageProfile, { coach: number; recognition: number }> = {
  light: { coach: 15, recognition: 10 },
  moderate: { coach: 60, recognition: 30 },
  heavy: { coach: 150, recognition: 45 },
  quota_max: { coach: 1_500, recognition: 60 },
};

export type CostEstimate = {
  basis: 'estimated_tokens' | 'measured_provider_usage';
  coachUsd: number;
  recognitionUsd: number;
  totalUsd: number;
};

function perRequestUsd(feature: AiFeature, assumptions = TOKEN_ASSUMPTIONS[feature]): number {
  const pricing = MODEL_PRICING[feature];
  return (
    (assumptions.inputTokens / 1_000_000) * pricing.usdPerMillionInputTokens +
    (assumptions.outputTokens / 1_000_000) * pricing.usdPerMillionOutputTokens
  );
}

// Estimated cost for one inference request using editable token assumptions.
export function estimateRequestCostUsd(
  feature: AiFeature,
  assumptions?: { inputTokens: number; outputTokens: number },
): number {
  return perRequestUsd(feature, assumptions);
}

// Estimated cost for a batch of measured provider usage. Only call this with
// real provider-reported values (e.g. summed provider_neurons or token
// columns); it returns null when there is no measured usage to price.
export function measuredCostUsd(input: {
  feature: AiFeature;
  promptTokens?: number | null;
  completionTokens?: number | null;
  neurons?: number | null;
}): number | null {
  const pricing = MODEL_PRICING[input.feature];
  if (input.neurons !== null && input.neurons !== undefined) {
    return (input.neurons / 1000) * NEURON_PRICE_USD_PER_1K;
  }
  if (input.promptTokens != null || input.completionTokens != null) {
    return (
      ((input.promptTokens ?? 0) / 1_000_000) * pricing.usdPerMillionInputTokens +
      ((input.completionTokens ?? 0) / 1_000_000) * pricing.usdPerMillionOutputTokens
    );
  }
  return null;
}

export type ScenarioInput = {
  activeUsers: number;
  usage: UsageProfile | { coach: number; recognition: number };
  // Share of active users expected to be on paid Premium. Free users still
  // consume AI, so AI cost applies to all active users.
  payingShare?: number;
};

export type ScenarioResult = {
  label: string;
  activeUsers: number;
  monthlyCoachRequests: number;
  monthlyRecognitionRequests: number;
  monthlyAiCostUsd: CostEstimate;
  monthlyInfraCostUsd: number;
  totalMonthlyCostUsd: number;
  grossPremiumRevenueUsd: number;
  netPremiumRevenueUsd: number;
  costPerActiveUserUsd: number;
  aiCostPerPayingUserUsd: number;
  contributionMarginPerPayingUserUsd: number | null;
  breakEvenPayingUsers: number | null;
};

function resolveUsage(usage: ScenarioInput['usage']) {
  return typeof usage === 'string' ? USAGE_PROFILES[usage] : usage;
}

export function modelScenario(input: ScenarioInput, label: string): ScenarioResult {
  const usage = resolveUsage(input.usage);
  const payingShare = input.payingShare ?? 0;
  const payingUsers = input.activeUsers * payingShare;

  const coachRequests = input.activeUsers * usage.coach;
  const recognitionRequests = input.activeUsers * usage.recognition;
  const coachUsd = coachRequests * perRequestUsd('coach');
  const recognitionUsd = recognitionRequests * perRequestUsd('recognition');
  const aiUsd = coachUsd + recognitionUsd;

  const infraUsd =
    INFRA_ASSUMPTIONS_USD_PER_MONTH.supabasePro +
    INFRA_ASSUMPTIONS_USD_PER_MONTH.workersPaid +
    INFRA_ASSUMPTIONS_USD_PER_MONTH.misc;
  const totalUsd = aiUsd + infraUsd;

  const { premiumMonthlyPriceInr, paymentFeeRate, inrPerUsd } = MONETIZATION_ASSUMPTIONS;
  const priceUsd = premiumMonthlyPriceInr / inrPerUsd;
  const grossRevenueUsd = payingUsers * priceUsd;
  const netRevenueUsd = grossRevenueUsd * (1 - paymentFeeRate);

  const aiCostPerPayingUserUsd = payingUsers > 0 ? aiUsd / payingUsers : 0;
  const infraPerPayingUserUsd = payingUsers > 0 ? infraUsd / payingUsers : 0;
  const contributionUsd = netRevenueUsd > 0
    ? priceUsd * (1 - paymentFeeRate) - aiCostPerPayingUserUsd - infraPerPayingUserUsd
    : null;

  // Break-even: paying users needed for net premium revenue to cover total cost.
  const netPerUserUsd = priceUsd * (1 - paymentFeeRate);
  const breakEven = netPerUserUsd > 0 && totalUsd > 0
    ? Math.ceil(totalUsd / netPerUserUsd)
    : null;

  return {
    label,
    activeUsers: input.activeUsers,
    monthlyCoachRequests: coachRequests,
    monthlyRecognitionRequests: recognitionRequests,
    monthlyAiCostUsd: {
      basis: 'estimated_tokens',
      coachUsd,
      recognitionUsd,
      totalUsd: aiUsd,
    },
    monthlyInfraCostUsd: infraUsd,
    totalMonthlyCostUsd: totalUsd,
    grossPremiumRevenueUsd: grossRevenueUsd,
    netPremiumRevenueUsd: netRevenueUsd,
    costPerActiveUserUsd: input.activeUsers > 0 ? totalUsd / input.activeUsers : 0,
    aiCostPerPayingUserUsd,
    contributionMarginPerPayingUserUsd: contributionUsd,
    breakEvenPayingUsers: breakEven,
  };
}
