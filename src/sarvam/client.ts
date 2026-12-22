// Shared hard stop for opt-in provider requests in this process, including failures.
// This is a request count, not an account balance or a distributed billing cap.
type Feature = 'voice' | 'backup';
let attempts = 0;
let nextWindow = 0;
const recent = new Map<string, number>();
function maximum() {
  const n = Number(process.env.SARVAM_MAX_REQUESTS);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
// Local server allowance only. Checking it never contacts the provider.
export function allowance(feature: Feature): {
  enabled: boolean;
  reason?: 'request_limit';
  remaining?: number;
  limit?: number;
} {
  const flag = feature === 'voice' ? process.env.SARVAM_VOICE_ENABLED : process.env.SARVAM_FALLBACK_ENABLED;
  const limit = maximum();
  if (flag !== 'true' || !process.env.SARVAM_API_KEY?.trim() || !limit) return { enabled: false } as const;
  const remaining = Math.max(0, limit - attempts);
  return { enabled: remaining > 0, limit, remaining, ...(remaining ? {} : { reason: 'request_limit' }) };
}
export function enabled(feature: Feature) {
  return allowance(feature).enabled;
}
export function checkAllowance(feature: Feature) {
  const state = allowance(feature);
  if (!state.enabled) throw new SarvamError(503, state.reason ?? 'disabled');
}
export class SarvamError extends Error {
  constructor(
    public status: number,
    public code: string,
    public providerStatus?: number,
  ) {
    super(code);
  }
}
export async function sarvam(
  user: string,
  path: '/speech-to-text' | '/text-to-speech' | '/v2/chat/completions',
  body: FormData | object,
  signal?: AbortSignal,
  started?: () => void,
) {
  const backup = path === '/v2/chat/completions';
  checkAllowance(backup ? 'backup' : 'voice');
  if (Date.now() >= nextWindow) {
    nextWindow = Date.now() + 60000;
    recent.clear();
  }
  const count = recent.get(user) ?? 0;
  if (count >= 8) throw new SarvamError(429, 'rate_limited');
  signal?.throwIfAborted();
  recent.set(user, count + 1);
  attempts++;
  started?.();
  const timeout = AbortSignal.timeout(backup ? 11000 : 18000);
  try {
    const form = body instanceof FormData;
    const response = await fetch('https://api.sarvam.ai' + path, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'api-subscription-key': process.env.SARVAM_API_KEY!.trim(),
        ...(form ? {} : { 'Content-Type': 'application/json' }),
      },
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      body: form ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      if (status === 402) throw new SarvamError(402, 'credits_exhausted', status);
      if (status === 429) throw new SarvamError(429, 'rate_limited', status);
      if (status === 401 || status === 403) throw new SarvamError(503, 'provider_access', status);
      if (status === 408 || status === 504) throw new SarvamError(504, 'provider_timeout', status);
      if (status === 400 || status === 415 || status === 422)
        throw new SarvamError(502, 'provider_input', status);
      throw new SarvamError(502, 'provider_unavailable', status);
    }
    return (await response.json()) as unknown;
  } catch (err) {
    if (err instanceof SarvamError) throw err;
    if (timeout.aborted || signal?.aborted) throw new SarvamError(504, 'provider_timeout');
    if (err instanceof SyntaxError) throw new SarvamError(502, 'provider_response');
    throw new SarvamError(502, 'provider_network');
  }
}
