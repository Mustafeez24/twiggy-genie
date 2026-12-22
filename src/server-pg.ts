import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { pool, query, transaction } from './db.js';
import * as commerce from './commerce-pg.js';
import { handleMcp } from './mcp/server.js';
import { cities } from './preferences.js';
import { chat, history, resetChat, invalidateReview } from './agent/chat.js';
import { transcript } from './agent/archive.js';
import { streamOrder } from './order-stream.js';
const app = express();
app.use(express.json({ limit: '64kb' }));
const configuredSecret = process.env.JWT_SECRET?.trim();
if (
  (!configuredSecret || configuredSecret === 'replace-with-a-long-random-secret') &&
  process.env.NODE_ENV !== 'test'
)
  throw new Error('Set JWT_SECRET privately before starting the server.');
const secret = configuredSecret || randomUUID();
const ttl = 12 * 60 * 60;
async function issueToken(userId: string, lifetime = ttl) {
  const jti = randomUUID(),
    expires = new Date(Date.now() + lifetime * 1000);
  await query('INSERT INTO sessions(id,user_id,expires_at) VALUES($1,$2,$3)', [jti, userId, expires]);
  return jwt.sign({ sub: userId, jti }, secret, { expiresIn: lifetime });
}
async function auth(req: any, res: any, next: any) {
  try {
    const raw = req.headers.authorization?.replace(/^Bearer /, '');
    if (!raw) throw new Error();
    const claims = jwt.verify(raw, secret) as any;
    const s = await query('SELECT user_id FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at>now()', [
      claims.jti,
      claims.sub,
    ]);
    if (!s.rowCount) throw new Error();
    req.userId = claims.sub;
    req.sessionId = claims.jti;
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized', message: 'Provide a valid bearer token.' });
  }
}
function route(fn: (req: any) => Promise<any>) {
  return async (req: any, res: any) => {
    try {
      res.json(await fn(req));
    } catch (e: any) {
      res.status(e.status ?? 400).json({ error: e.code ?? 'request_failed', message: e.message });
    }
  };
}
app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch {
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});
app.get('/api/ready', async (_req, res) => {
  try {
    const r = await query(
      `SELECT (SELECT count(*)::int FROM restaurants) restaurants,(SELECT count(*)::int FROM dishes) dishes,(SELECT count(DISTINCT city)::int FROM restaurants) cities`,
    );
    const row = r.rows[0],
      ok = row.restaurants === 120 && row.dishes === 3000 && row.cities === 6;
    res.status(ok ? 200 : 503).json({ ok, ...row, evaluation_version: 1 });
  } catch {
    res.status(503).json({ ok: false });
  }
});
// Only the browser demo gets a one-day return cookie. Evaluator tokens stay independent.
const daySeconds = 24 * 60 * 60;
const demoCookie = 'twiggy_demo_v1';
const cookieOptions = {
  path: '/api/demo',
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.PUBLIC_BASE_URL?.startsWith('https://') === true,
};
app.post(
  '/api/demo/resume',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('X-Twiggy-Demo') !== '1') return res.sendStatus(403);
    const token = req.headers.cookie
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(demoCookie + '='))
      ?.slice(demoCookie.length + 1);
    if (!token) return res.sendStatus(204);
    req.headers.authorization = 'Bearer ' + token;
    next();
  },
  auth,
  async (req: any, res) => {
    const p = await commerce.profile(req.userId);
    if (!('demo' in p && p.demo)) return res.sendStatus(403);
    res.json({ token: req.headers.authorization.slice(7) });
  },
);
app.post(['/api/eval/token', '/api/demo/start'], async (req, res) => {
  const demo = req.path === '/api/demo/start';
  if (demo && req.get('X-Twiggy-Demo') !== '1') return res.sendStatus(403);
  const shape = z
    .object({
      diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
      allergens: z.array(z.string()).optional(),
      city: z.string(),
      budget: z.number().int().positive().optional(),
    })
    .strict();
  const parsed = shape.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_profile' });
  try {
    const userId = await commerce.newUser(parsed.data);
    const token = await issueToken(userId, demo ? daySeconds : ttl);
    if (demo) res.cookie(demoCookie, token, { ...cookieOptions, maxAge: daySeconds * 1000 });
    res.set('Cache-Control', 'no-store').status(200).json({ token });
  } catch (e: any) {
    res.status(400).json({ error: 'invalid_profile', message: e.message });
  }
});
app.post('/api/auth/signup', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email().max(254),
        password: z
          .string()
          .min(10)
          .refine((s) => !bcrypt.truncates(s)),
        city: z.enum(cities),
        diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
        allergens: z.array(z.string()).default([]),
        budget: z.number().int().positive().default(500),
        address: z.string().trim().min(1).max(180),
      })
      .parse(req.body);
    const id = await commerce.newUser({ ...body, password_hash: await bcrypt.hash(body.password, 12) });
    res.status(201).json({ token: await issueToken(id), profile: await commerce.profile(id) });
  } catch (e: any) {
    if (e.code === '23505')
      return res
        .status(409)
        .json({ error: 'account_exists', message: 'This email already has an account. Sign in instead.' });
    res
      .status(400)
      .json({ error: 'signup_failed', message: 'Check your email, password and delivery settings.' });
  }
});
app.post('/api/auth/login', async (req, res) => {
  try {
    const body = z
        .object({ email: z.string().trim().email().max(254), password: z.string() })
        .parse(req.body),
      r = await query('SELECT id,password_hash FROM users WHERE email=$1', [body.email]),
      u = r.rows[0];
    if (!u?.password_hash || !(await bcrypt.compare(body.password, u.password_hash)))
      return res.status(401).json({ error: 'invalid_credentials' });
    res.json({ token: await issueToken(u.id), profile: await commerce.profile(u.id) });
  } catch {
    res.status(400).json({ error: 'login_failed' });
  }
});
app.post('/api/auth/logout', auth, async (req: any, res) => {
  await query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [req.sessionId, req.userId]);
  res.clearCookie(demoCookie, cookieOptions);
  res.json({ ok: true });
});
app.get(
  '/api/profile',
  auth,
  route((req) => commerce.profile(req.userId)),
);
app.patch(
  '/api/profile',
  auth,
  route(async (req) => {
    const body = z
      .object({
        city: z.string().optional(),
        diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
        allergens: z.array(z.string()).optional(),
        budget: z.number().int().positive().optional(),
        address: z.string().trim().min(1).max(180).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .parse(req.body);
    await transaction(async (c) => {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.userId]);
      const old = await commerce.profile(req.userId, c);
      const city = body.city ?? old.city,
        loc = await c.query('SELECT avg(lat) lat,avg(lng) lng FROM restaurants WHERE city=$1', [city]);
      if (!loc.rows[0].lat)
        throw new commerce.CommerceError('unknown_city', 'Choose one of the six catalogue cities.');
      await c.query('UPDATE profiles SET city=$1,diet=$2,budget=$3,version=version+1 WHERE user_id=$4', [
        city,
        body.diet ?? old.diet,
        body.budget ?? old.budget,
        req.userId,
      ]);
      await c.query('UPDATE addresses SET address=$1,lat=$2,lng=$3,updated_at=now() WHERE user_id=$4', [
        body.address ?? old.address,
        body.lat ?? (city === old.city ? old.lat : loc.rows[0].lat),
        body.lng ?? (city === old.city ? old.lng : loc.rows[0].lng),
        req.userId,
      ]);
      if (body.allergens)
        await c.query('UPDATE user_preferences SET allergens=$1 WHERE user_id=$2', [
          commerce.normalizeAllergens(body.allergens),
          req.userId,
        ]);
      await invalidateReview(c, req.userId, false);
    });
    return commerce.profile(req.userId);
  }),
);
app.get(
  '/api/restaurants',
  auth,
  route((req) =>
    commerce.search(req.userId, {
      ...req.query,
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
      min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
      max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
      max_eta: req.query.max_eta ? Number(req.query.max_eta) : undefined,
      veg: req.query.veg === undefined ? undefined : req.query.veg === 'true',
    }),
  ),
);
app.get(
  '/api/restaurants/:id/menu',
  auth,
  route((req) => commerce.menu(req.userId, req.params.id)),
);
app.get(
  '/api/cart',
  auth,
  route((req) => commerce.viewCart(req.userId)),
);
app.post(
  '/api/cart/items',
  auth,
  route((req) => commerce.add(req.userId, req.body.dish_id, req.body.quantity ?? 1, req.body)),
);
app.post(
  '/api/order/preview',
  auth,
  route((req) => commerce.preview(req.userId)),
);
app.post(
  '/api/order/place',
  auth,
  route((req) => commerce.place(req.userId, req.body.confirmation_id, req.body.second_approval === true)),
);
app.post(
  '/api/order/confirm',
  auth,
  route((req) => {
    if (typeof req.body.confirmation_id !== 'string')
      throw new commerce.CommerceError('confirmation_required', 'Confirm a current preview first.');
    return commerce.place(req.userId, req.body.confirmation_id, req.body.second_approval === true);
  }),
);
// Owner-only receipts let clients reconcile an uncertain placement independently of chat.
app.get(
  '/api/orders',
  auth,
  route(async (req) => {
    const { rows } = await query(
      `
    SELECT o.id,o.total,o.status,o.restaurant_id,
      (SELECT jsonb_agg(jsonb_build_object('dish_id',i.dish_id,'quantity',i.quantity,
        'line_total',i.line_total) ORDER BY i.id) FROM order_items i WHERE i.order_id=o.id) AS lines,
      (SELECT jsonb_agg(h.status ORDER BY h.occurred_at,h.id) FROM order_status_history h WHERE h.order_id=o.id) AS transitions
    FROM orders o WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 20`,
      [req.userId],
    );
    return { orders: rows };
  }),
);
app.get(
  '/api/orders/:id',
  auth,
  route((req) => commerce.track(req.userId, req.params.id)),
);
app.get('/api/orders/:id/events', auth, streamOrder);
app.get('/api/chat/history', auth, history);
app.get(
  '/api/chat/archives/:id',
  auth,
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  route((req) => transcript(req.userId, req.params.id)),
);
app.post('/api/chat', auth, chat);
app.post(
  '/api/chat/new',
  auth,
  route((req) => resetChat(req.userId)),
);
app.all('/mcp', async (req: any, res: any) => {
  try {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    if (!token) throw new Error();
    const claims = jwt.verify(token, secret) as any,
      s = await query('SELECT user_id FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at>now()', [
        claims.jti,
        claims.sub,
      ]);
    if (!s.rowCount) throw new Error();
    await handleMcp(req, res, claims.sub);
  } catch {
    if (!res.headersSent) res.status(401).json({ error: 'unauthorized' });
  }
});
const port = Number(process.env.PORT ?? 3000);
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist/public')));
  app.get('/{*path}', (req, res, next) =>
    req.path.startsWith('/api/') || req.path === '/mcp'
      ? next()
      : res.sendFile(path.resolve('dist/public/index.html')),
  );
}
if (process.env.NODE_ENV !== 'test')
  app.listen(port, () => console.log(`Twiggy Genie listening on ${port}`));
export { app };
