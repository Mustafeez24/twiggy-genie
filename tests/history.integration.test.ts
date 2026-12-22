import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../src/server-pg.js';
import { query } from '../src/db.js';

const user = { city: 'Bengaluru', diet: 'veg', budget: 500, allergens: ['peanut'] };
async function demo() {
  const { body } = await request(app).post('/api/eval/token').send(user).expect(200);
  const headers = { Authorization: 'Bearer ' + body.token };
  const post = (path: string, data = {}) => request(app).post(path).set(headers).send(data);
  const get = (path: string) => request(app).get(path).set(headers);
  return { post, get, history: async () => (await get('/api/chat/history').expect(200)).body };
}
describe('Recent conversations', () => {
  it('archives the entire transcript for the owner, including lines beyond the 20-message model context', async () => {
    const a = await demo(),
      other = await demo();
    const owner = (await a.get('/api/profile')).body.id;
    await query(
      `INSERT INTO conversation_history(user_id,conversation_id,role,content)
   SELECT $1,'genie','user',jsonb_build_object('text','Question '||n) FROM generate_series(1,25) n`,
      [owner],
    );
    await a.post('/api/cart/items', { dish_id: 'D0001' }).expect(200);
    // An interrupted active user turn cannot be archived until the admission lock expires.
    await a.post('/api/chat/new').expect(409);
    await query("UPDATE conversation_history SET created_at=now()-interval '2 minutes' WHERE user_id=$1", [
      owner,
    ]);
    const approval = (await a.post('/api/chat', { message: 'Review order' })).body.review;
    expect(approval.turn).toBeTruthy();
    await a.post('/api/chat/new').expect(200);
    await a.post('/api/chat/new').expect(200);
    const history = await a.history();
    expect(history.messages).toEqual([]);
    expect(history.review).toBeNull();
    expect(history.archives).toHaveLength(1);
    const [item] = history.archives;
    expect(item).toMatchObject({ title: 'Question 1', count: 27 });
    const path = '/api/chat/archives/' + item.id;
    const past = (await a.get(path).expect(200)).body;
    expect(past.messages).toHaveLength(27);
    expect(past.messages.at(-1).text).toContain('Review your simulated order');
    expect(JSON.stringify(past)).not.toMatch(/pending|confirmation_id|session|choices/);
    expect((await other.history()).archives).toEqual([]);
    await other.get(path).expect(404);
    await a.get('/api/chat/archives/genie').expect(404);
    await request(app).get(path).expect(401);
    expect((await a.post('/api/chat', { message: 'yes', review: approval.turn })).body.reply).toContain(
      'no current review',
    );
    expect((await a.get('/api/cart')).body.total).toBe(343);
    await query(
      "UPDATE conversation_history SET created_at=now()-interval '23 hours' WHERE user_id=$1 AND conversation_id=$2",
      [owner, item.id],
    );
    expect((await a.history()).archives).toHaveLength(1);
    await query(
      "UPDATE conversation_history SET created_at=now()-interval '24 hours' WHERE user_id=$1 AND conversation_id=$2",
      [owner, item.id],
    );
    expect((await a.history()).archives).toEqual([]);
    await a.get(path).expect(404);
  });
  it('keeps browser demo sessions separate from evaluator access and revokes on sign out', async () => {
    const api = request(app);
    const evaluation = await api.post('/api/eval/token').send(user).expect(200);
    expect(evaluation.headers['set-cookie']).toBeUndefined();
    const h = { 'X-Twiggy-Demo': '1' };
    const first = await api.post('/api/demo/start').set(h).send(user).expect(200);
    const cookie = first.headers['set-cookie'][0];
    expect(cookie).toContain('HttpOnly');
    const saved = cookie.split(';')[0];
    await api.post('/api/demo/resume').set('Cookie', saved).expect(403);
    const resume = () => api.post('/api/demo/resume').set(h).set('Cookie', saved);
    expect((await resume().expect(200)).body.token).toBe(first.body.token);
    await api
      .post('/api/auth/logout')
      .set('Authorization', 'Bearer ' + first.body.token)
      .expect(200);
    await resume().expect(401);
  });
});
