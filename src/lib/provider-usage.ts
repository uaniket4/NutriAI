// Defensive extraction of provider usage metadata from a Workers AI response.
// Workers AI only reports usage for some models and response shapes; when it
// is absent every field stays null and callers must record NULL — never
// fabricate token counts or neuron consumption.
export type ProviderUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
  neurons: number | null;
};

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function asUsageRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

// Checks the response locations Workers AI has been observed to use:
// top-level `usage`, `result.usage` (native run-model shape) and
// `result.response.usage` (nested variants). OpenAI-style `result.usage`
// with prompt_tokens/completion_tokens is also accepted.
export function extractProviderUsage(body: unknown): ProviderUsage | null {
  const root = asUsageRecord(body);
  if (!root) return null;
  const result = asUsageRecord(root.result);
  const candidates = [
    root.usage,
    result?.usage,
    asUsageRecord(result?.response)?.usage,
  ];

  for (const candidate of candidates) {
    const usage = asUsageRecord(candidate);
    if (!usage) continue;
    const promptTokens = asFiniteNumber(usage.prompt_tokens ?? usage.input_tokens);
    const completionTokens = asFiniteNumber(usage.completion_tokens ?? usage.output_tokens);
    const neurons = asFiniteNumber(usage.neurons);
    if (promptTokens !== null || completionTokens !== null || neurons !== null) {
      return { promptTokens, completionTokens, neurons };
    }
  }
  return null;
}
