import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/server-pg.js';

const profile = {
  city: 'Bengaluru',
  diet: 'veg',
  budget: 900,
  allergens: ['peanut'],
  address: 'Test lane',
};
async function demo() {
  const { city, diet, budget, allergens } = profile;
  const token = (
    await request(app).post('/api/eval/token').send({ city, diet, budget, allergens }).expect(200)
  ).body.token;
  const header = { Authorization: 'Bearer ' + token };
  const get = (path: string) => request(app).get(path).set(header);
  const post = (path: string, data = {}) => request(app).post(path).set(header).send(data);
  const chat = async (message: string, review?: string) =>
    (await post('/api/chat', { message, review }).expect(200)).body;
  return { header, get, post, chat };
}
describe('Account and chat boundaries', () => {
  it('registers a profile, revokes the session and authenticates again', async () => {
    const credentials = { email: randomUUID() + '@example.test', password: randomUUID() };
    const signup = (fields = {}) =>
      request(app)
        .post('/api/auth/signup')
        .send({ ...profile, ...credentials, ...fields });
    await signup({ city: 'Other' }).expect(400);
    await signup({ password: 'ü'.repeat(37) }).expect(400);
    const created = await signup().expect(201);
    expect(created.body.profile).toMatchObject({ ...profile, demo: false });
    expect(created.body.profile).not.toHaveProperty('password_hash');
    await signup().expect(409);
    const header = { Authorization: 'Bearer ' + created.body.token };
    await request(app).post('/api/auth/logout').set(header).expect(200);
    await request(app).get('/api/profile').set(header).expect(401);
    await request(app)
      .post('/api/auth/login')
      .send({ ...credentials, password: 'wrong' })
      .expect(401);
    const again = await request(app).post('/api/auth/login').send(credentials).expect(200);
    expect(again.body.profile.id).toBe(created.body.profile.id);
    expect(again.body.token).not.toBe(created.body.token);
  }, 15000);
  it('rejects an old yes after a profile change and rechecks the saved budget', async () => {
    const a = await demo();
    await a.post('/api/cart/items', { dish_id: 'D0001' }).expect(200);
    const review = (await a.chat('review order')).review;
    expect(review.turn).toBeTruthy();
    await request(app)
      .patch('/api/profile')
      .set(a.header)
      .send({ budget: 100, address: 'Another test lane' })
      .expect(200);
    expect((await a.get('/api/chat/history')).body.review).toBeNull();
    expect((await a.chat('yes', review.turn)).reply).toContain('no current review');
    expect((await a.chat('review order')).error).toBe('over_budget');
    expect((await a.get('/api/cart')).body.total).toBe(343);
  });
  it('archives only my chat, retains the cart and expires consent', async () => {
    const a = await demo(),
      b = await demo();
    for (const user of [a, b]) await user.post('/api/cart/items', { dish_id: 'D0001' }).expect(200);
    const mine = await a.chat('Set D0001 to 2'),
      other = await b.chat('Review order');
    expect(mine.cart.total).toBe(686);
    await a.post('/api/chat/new').expect(200);
    expect((await a.get('/api/chat/history')).body).toMatchObject({ messages: [], review: null });
    expect((await b.get('/api/chat/history')).body.review.turn).toBe(other.review.turn);
    expect((await a.chat('yes', mine.review.turn)).reply).toContain('no current review');
    expect((await a.get('/api/cart')).body.lines[0].quantity).toBe(2);
  });
});
