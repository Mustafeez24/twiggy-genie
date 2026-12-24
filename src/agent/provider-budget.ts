// Synchronously reserve before dispatch. Process-scoped, never a billing guarantee.
export function requestBudget(raw?: string) {
  const limit = raw && /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : 0;
  let remaining = limit;
  return {
    available: () => remaining > 0,
    snapshot: () => ({ limit, remaining }),
    take() {
      if (remaining <= 0) return false;
      remaining--;
      return true;
    },
  };
}
export const geminiBudget = requestBudget(process.env.GEMINI_MAX_REQUESTS);

export function googleKey() {
  return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
}

export function chatStatus() {
  const configured =
    process.env.TWIGGY_NO_MODEL !== '1' &&
    process.env.TWIGGY_ENABLE_GEMINI === 'true' &&
    /^gemini-[a-z0-9._-]+$/i.test(process.env.GEMINI_MODEL ?? '') &&
    Boolean(googleKey());
  return configured
    ? { enabled: geminiBudget.available(), ...geminiBudget.snapshot() }
    : { enabled: false, limit: 0, remaining: 0 };
}

export function modelAvailable() {
  return chatStatus().enabled;
}
