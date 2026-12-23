// One process, no background resets or retries. This limits attempts made by
// this server, not the provider account. A restart starts a new allowance.
export function requestBudget(raw?: string) {
  let remaining = raw && /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : 0;
  return {
    available: () => remaining > 0,
    take() {
      if (remaining <= 0) return false;
      remaining--;
      return true;
    },
  };
}
export const geminiBudget = requestBudget(process.env.GEMINI_MAX_REQUESTS);

export function modelAvailable() {
  return (
    process.env.TWIGGY_NO_MODEL !== '1' &&
    process.env.TWIGGY_ENABLE_GEMINI === 'true' &&
    /^gemini-[a-z0-9._-]+$/i.test(process.env.GEMINI_MODEL ?? '') &&
    Boolean(process.env.GOOGLE_API_KEY?.trim()) &&
    geminiBudget.available()
  );
}
