import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/server-pg.js';
import { allTools, track } from '../src/commerce-pg.js';
import { query, transaction } from '../src/db.js';
import { cancelOrder, transitions } from '../src/lifecycle.js';

async function account() {
  const {
    body: { token },
  } = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'veg', city: 'Bengaluru', allergens: [], budget: 500 });
  const header = 'Bearer ' + token;
  const post = (path: string, data: object) =>
    request(app).post(path).set('Authorization', header).send(data);
  const get = (path: string) => request(app).get(path).set('Authorization', header);
  return { post, get };
}

async function placed() {
  const a = await account();
  await a.post('/api/cart/items', { dish_id: 'D0001' }).expect(200);
  const preview = await a.post('/api/order/preview', {}).expect(200);
  const result = await a
    .post('/api/order/place', { confirmation_id: preview.body.confirmation_id })
    .expect(200);
  const id = result.body.order_id;
  const { rows } = await query('SELECT user_id FROM orders WHERE id=$1', [id]);
  return { ...a, id, user: rows[0].user_id };
}

// Move only a freshly created test order. No testing clock is exposed over HTTP or MCP.
async function age(id: string, seconds: number) {
  await transaction(async (tx) => {
    await tx.query("UPDATE orders SET created_at=now()-$2*interval '1 second' WHERE id=$1", [id, seconds]);
    await tx.query(
      `UPDATE order_status_history SET occurred_at=(SELECT created_at FROM orders WHERE id=$1)
      WHERE order_id=$1 AND status='PLACED'`,
      [id],
    );
  });
}

describe('Order clock and private event streams', () => {
  it('advances at the exact clock boundaries', () => {
    const order = { status: 'PLACED' as const, created_at: new Date(0) };
    for (const [ms, count] of [
      [14999, 0],
      [15000, 1],
      [119999, 1],
      [120000, 2],
      [150000, 3],
      [180000, 4],
    ])
      expect(transitions(order, new Date(ms))).toHaveLength(count);
    expect(transitions({ ...order, status: 'CANCELLED' }, new Date(999999))).toEqual([]);
  });

  it('catches up after downtime exactly once under concurrent reads', async () => {
    const a = await placed();
    await age(a.id, 210);
    const states = await Promise.all([
      track(a.user, a.id),
      allTools(a.user).track_order({ order_id: a.id }),
      track(a.user, a.id),
    ]);
    const expected = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
    for (const s of states) {
      expect(s.status).toBe('DELIVERED');
      expect(s.timestamps.map((t) => t.status)).toEqual(expected);
      expect(s.timestamps.map((t) => Date.parse(t.at) - Date.parse(s.timestamps[0].at))).toEqual([
        0, 15000, 120000, 150000, 180000,
      ]);
    }
    const response = await a.get('/api/orders/' + a.id + '/events').expect(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.text).toContain('event: order');
    expect(response.text).toContain('DELIVERED');
    expect(response.text).not.toMatch(/address|user_id|Bearer|confirmation_id/);
    await expect(cancelOrder(a.user, a.id)).rejects.toMatchObject({ code: 'not_cancellable' });
  });

  it('cancels an accepted order once and never advances it again', async () => {
    const a = await placed();
    await age(a.id, 30);
    const api = allTools(a.user);
    expect((await track(a.user, a.id)).status).toBe('ACCEPTED');
    await Promise.all([api.cancel_order({ order_id: a.id }), api.cancel_order({ order_id: a.id })]);
    await query("UPDATE orders SET created_at=now()-interval '1 hour' WHERE id=$1", [a.id]);
    const final = await track(a.user, a.id);
    expect(final.status).toBe('CANCELLED');
    expect(final.timestamps.map((t) => t.status)).toEqual(['PLACED', 'ACCEPTED', 'CANCELLED']);
    expect(final.can_cancel).toBe(false);
  });

  it('commits missed stages before rejecting late cancellation', async () => {
    const a = await placed();
    await age(a.id, 125);
    await expect(cancelOrder(a.user, a.id)).rejects.toMatchObject({ code: 'not_cancellable' });
    const { rows } = await query('SELECT status FROM orders WHERE id=$1', [a.id]);
    expect(rows[0].status).toBe('PREPARING');
  });

  it('rejects unauthenticated and cross-user access before streaming', async () => {
    const a = await placed(),
      b = await account();
    const path = '/api/orders/' + a.id;
    await request(app)
      .get(path + '/events')
      .expect(401);
    await b.get(path + '/events').expect(404);
    await b.get(path).expect(404);
    const blocked = await b.post('/api/chat', { message: 'Cancel order ' + a.id });
    expect(blocked.body.error).toBe('not_found');
    expect((await a.get(path)).body.status).toBe('PLACED');
    const cancelled = await a.post('/api/chat', { message: 'Cancel order ' + a.id });
    expect(cancelled.body.order_id).toBe(a.id);
    expect(cancelled.body.reply).toContain('cancelled');
    const history = await a.get('/api/chat/history');
    expect(history.body.order_id).toBe(a.id);
  });
});
