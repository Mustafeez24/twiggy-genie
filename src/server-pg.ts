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
import { chat, history } from './agent/chat.js';
import { streamOrder } from './order-stream.js';
const app = express();
app.use(express.json({ limit: '64kb' }));
const secret = process.env.JWT_SECRET ?? 'local-dev-only-change-this-secret';
const ttl = 12 * 60 * 60;
async function issueToken(userId: string) {
  const jti = randomUUID(),
    expires = new Date(Date.now() + ttl * 1000);
  await query('INSERT INTO sessions(id,user_id,expires_at) VALUES($1,$2,$3)', [jti, userId, expires]);
  return jwt.sign({ sub: userId, jti }, secret, { expiresIn: ttl });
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
    res.status(ok ? 200 : 503).json({ ok, ...row });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.post('/api/eval/token', async (req, res) => {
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
    res.status(200).json({ token: await issueToken(userId) });
  } catch (e: any) {
    res.status(400).json({ error: 'invalid_profile', message: e.message });
  }
});
app.post('/api/auth/signup', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().email(),
        password: z.string().min(10),
        city: z.string(),
        diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
        allergens: z.array(z.string()).default([]),
        budget: z.number().int().positive().default(500),
        address: z.string().min(1),
      })
      .parse(req.body);
    const id = await commerce.newUser({ ...body, password_hash: await bcrypt.hash(body.password, 12) });
    res.status(201).json({ token: await issueToken(id), profile: await commerce.profile(id) });
  } catch (e: any) {
    res.status(400).json({ error: 'signup_failed', message: e.message });
  }
});
app.post('/api/auth/login', async (req, res) => {
  try {
    const body = z.object({ email: z.string().email(), password: z.string() }).parse(req.body),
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
    const old = await commerce.profile(req.userId),
      body = z
        .object({
          city: z.string().optional(),
          diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
          allergens: z.array(z.string()).optional(),
          budget: z.number().int().positive().optional(),
          address: z.string().min(1).optional(),
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
        })
        .parse(req.body);
    await transaction(async (c) => {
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
        body.lat ?? loc.rows[0].lat,
        body.lng ?? loc.rows[0].lng,
        req.userId,
      ]);
      if (body.allergens)
        await c.query('UPDATE user_preferences SET allergens=$1 WHERE user_id=$2', [
          commerce.normalizeAllergens(body.allergens),
          req.userId,
        ]);
      await c.query('UPDATE order_confirmations SET used=true WHERE user_id=$1 AND used=false', [
        req.userId,
      ]);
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
app.get(
  '/api/orders/:id',
  auth,
  route((req) => commerce.track(req.userId, req.params.id)),
);
app.get('/api/orders/:id/events', auth, streamOrder);
app.get('/api/chat/history', auth, history);
app.post('/api/chat', auth, chat);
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
