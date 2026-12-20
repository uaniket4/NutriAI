// Server-side payload fingerprint for recognition request idempotency.
// Bump PROMPT_VERSION whenever the recognition prompt, output schema or
// catalogue-matching semantics change so stored results are never replayed
// across incompatible model behaviour.
export const PROMPT_VERSION = '2026-12-14-thali-v2';

export type RecognitionFingerprintInput = {
  imageBase64: string;
  language: string;
  model: string;
  promptVersion?: string;
};

export async function computeRecognitionFingerprint(
  input: RecognitionFingerprintInput,
): Promise<string> {
  const payload = [
    input.imageBase64,
    input.language,
    input.model,
    input.promptVersion ?? PROMPT_VERSION,
  ].join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
