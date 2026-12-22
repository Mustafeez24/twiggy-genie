import {describe,it,expect} from 'vitest';import{randomUUID}from'node:crypto';import request from'supertest';import{app}from'../src/server-pg.js';import{newUser,add,viewCart,preview,place,CommerceError}from'../src/commerce-pg.js';import{query}from'../src/db.js';
describe('Neon PostgreSQL integration',()=>{
 it('keeps evaluator contract exact and creates independent empty users',async()=>{const payload={diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500};const a=await request(app).post('/api/eval/token').send(payload),b=await request(app).post('/api/eval/token').send(payload);expect(a.status).toBe(200);expect(Object.keys(a.body)).toEqual(['token']);expect(a.body.token).not.toBe(b.body.token);const cart=await request(app).get('/api/cart').set('Authorization',`Bearer ${a.body.token}`);expect(cart.status).toBe(200);expect(cart.body.lines).toEqual([]);expect((await request(app).post('/api/eval/token').send({...payload,extra:true})).status).toBe(400);expect((await request(app).post('/api/eval/token').send({diet:'jain',allergens:[],city:'Delhi'})).status).toBe(200);expect((await request(app).get('/api/cart')).status).toBe(401);expect((await request(app).get('/api/cart').set('Authorization','Bearer invalid')).status).toBe(401);});
 it('supports signup, login, profile edits, and revocable logout',async()=>{const email=`neon-${randomUUID()}@example.test`,signup=await request(app).post('/api/auth/signup').send({email,password:'local-test-password-123',city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:700,address:'Test address'});expect(signup.status).toBe(201);const login=await request(app).post('/api/auth/login').send({email,password:'local-test-password-123'});expect(login.status).toBe(200);const updated=await request(app).patch('/api/profile').set('Authorization',`Bearer ${login.body.token}`).send({city:'Mumbai',budget:800,allergens:['tree nuts']});expect(updated.status).toBe(200);expect(updated.body.city).toBe('Mumbai');const logout=await request(app).post('/api/auth/logout').set('Authorization',`Bearer ${login.body.token}`);expect(logout.body.ok).toBe(true);expect((await request(app).get('/api/profile').set('Authorization',`Bearer ${login.body.token}`)).status).toBe(401);});
 it('enforces per-user ownership, allergens, and atomic budgets',async()=>{const id=await newUser({city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500}),other=await newUser({city:'Bengaluru',diet:'veg',budget:500});await expect(add(id,'D0010')).rejects.toThrow(CommerceError);await expect(add(id,'D0001',2)).rejects.toThrow(/₹686/);expect((await viewCart(id)).lines).toHaveLength(0);await add(id,'D0001');expect((await viewCart(other)).lines).toHaveLength(0);});
 it('places one normal order and persists it through PostgreSQL reads',async()=>{const id=await newUser({city:'Bengaluru',diet:'veg',budget:500});await add(id,'D0001');const p=await preview(id);const result=await place(id,p.confirmation_id);expect(result.status).toBe('PLACED');await expect(place(id,p.confirmation_id)).rejects.toThrow();const tracked=await query('SELECT status FROM orders WHERE id=$1 AND user_id=$2',[result.order_id,id]);expect(tracked.rows[0].status).toBe('PLACED');});
 it('requires a distinct second high-value approval',async()=>{const id=await newUser({city:'Hyderabad',diet:'veg',budget:3000});await add(id,'D0076',6);const first=await preview(id);expect(first.total).toBe(2058);expect(first.confirmation_stage).toBe(1);const pending:any=await place(id,first.confirmation_id);expect(pending.pending_second_confirmation).toBe(true);expect(pending.confirmation_stage).toBe(2);await expect(place(id,first.confirmation_id,true)).rejects.toThrow();const placed=await place(id,pending.confirmation_id,true);expect(placed.status).toBe('PLACED');});
 it('rejects confirmations from a different user or an edited cart', async () => {
   const profile = { city: 'Bengaluru', diet: 'veg' as const, budget: 900 };
   const owner = await newUser(profile);
   const other = await newUser(profile);
   await add(owner, 'D0001');
   const { confirmation_id } = await preview(owner);
   await expect(place(other, confirmation_id)).rejects.toMatchObject({ code: 'invalid_confirmation' });
   await add(owner, 'D0001');
   await expect(place(owner, confirmation_id)).rejects.toBeInstanceOf(CommerceError);
   const orders = await query('SELECT id FROM orders WHERE user_id IN ($1, $2)', [owner, other]);
   expect(orders.rows).toHaveLength(0);
 });

 it('rejects an expired confirmation and keeps the cart', async () => {
   const user = await newUser({ city: 'Bengaluru', diet: 'veg', budget: 500 });
   await add(user, 'D0001');
   const { confirmation_id } = await preview(user);
   await query("UPDATE order_confirmations SET expires_at=now()-interval '1 minute' WHERE id=$1", [confirmation_id]);
   await expect(place(user, confirmation_id)).rejects.toMatchObject({ code: 'invalid_confirmation' });
   expect((await viewCart(user)).lines).toHaveLength(1);
 });

 // The original developer's import is optional and contains private local records.
 it.runIf(process.env.CHECK_ORIGINAL_SQLITE_IMPORT === '1')('retains imported SQLite accounts and orders in PostgreSQL',async()=>{const r=await query('SELECT (SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM orders) orders');expect(r.rows[0].users).toBeGreaterThanOrEqual(27);expect(r.rows[0].orders).toBeGreaterThanOrEqual(6);});
});
