import type { RequestHandler } from 'express';

// Bound anonymous bursts even on a small, single-process host. Never trust a
// forwarded IP unless the operator explicitly configured the proxy hop count.
export function bursts(limit: number, windowMs = 60000): RequestHandler {
  const buckets = new Map<string, number>();
  let reset = Date.now() + windowMs;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= reset) {
      buckets.clear();
      reset = now + windowMs;
    }
    const ip = req.ip || 'unknown';
    const count = buckets.get(ip) ?? 0;
    if (count >= limit || (count === 0 && buckets.size >= 10000)) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((reset - now) / 1000))));
      res
        .status(429)
        .json({ error: 'rate_limited', message: 'Too many requests. Please try again shortly.' });
      return;
    }
    buckets.set(ip, count + 1);
    next();
  };
}
export const publicOrigin = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_BASE_URL;
const allowed = new Set(
  [publicOrigin, ...(process.env.MCP_ALLOWED_ORIGINS ?? '').split(',')]
    .filter(Boolean)
    .map((value) => new URL(value!.trim()).origin),
);
export const httpPolicy: RequestHandler = (req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  });
  if (req.path.startsWith('/api/') || req.path.toLowerCase().replace(/\/+$/, '') === '/mcp')
    res.set('Cache-Control', 'no-store');
  if (process.env.NODE_ENV === 'production') {
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:",
    );
  }
  next();
};
export const mcpOrigin: RequestHandler = (req, res, next) => {
  const origin = req.get('Origin');
  // Native SDK requests have no Origin. Browser origins require an exact match.
  if (origin !== undefined && !allowed.has(origin)) {
    res.status(403).json({ error: 'origin_denied' });
    return;
  }
  next();
};
