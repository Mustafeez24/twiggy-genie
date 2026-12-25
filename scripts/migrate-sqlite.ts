import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const file = process.env.LEGACY_SQLITE_PATH ?? path.resolve('data/twiggy.sqlite');
if (!fs.existsSync(file)) {
  console.log('Legacy SQLite file not found. No records imported.');
  process.exit(0);
}

// The legacy importer is the only SQLite reader. Release its file handle
// before opening PostgreSQL, including when a legacy table is missing.
function readLegacy(filename: string) {
  const source = new DatabaseSync(filename, { readOnly: true });
  try {
    const rows = (table: 'users' | 'carts' | 'orders' | 'previews') =>
      source.prepare(`SELECT * FROM ${table}`).all() as any[];
    return {
      users: rows('users'),
      carts: rows('carts'),
      orders: rows('orders'),
      previews: rows('previews'),
    };
  } finally {
    source.close();
  }
}

const { users, carts, orders, previews } = readLegacy(file);
process.env.DB_CONNECTION_ROLE = 'migration';
const { transaction, pool } = await import('../src/db.js');
let usersSeen=0,cartLines=0,ordersSeen=0,orderLines=0,confirmations=0;
await transaction(async c=>{for(const u of users){await c.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[u.id,u.email,u.password_hash]);const exists=await c.query('SELECT 1 FROM profiles WHERE user_id=$1',[u.id]);if(!exists.rowCount){await c.query('INSERT INTO profiles(user_id,city,diet,budget,version) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[u.id,u.city,u.diet,u.budget,u.version??1]);await c.query('INSERT INTO addresses(user_id,address,lat,lng) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[u.id,u.address,u.lat,u.lng]);await c.query('INSERT INTO user_preferences(user_id,allergens) VALUES($1,$2) ON CONFLICT DO NOTHING',[u.id,JSON.parse(u.allergens??'[]')]);await c.query('INSERT INTO carts(id,user_id,restaurant_id,version,constraints) VALUES($1,$2,NULL,0,$3) ON CONFLICT(user_id) DO NOTHING',[randomUUID(),u.id,'{}']);}usersSeen++;}
for(const old of carts){const cr=await c.query('SELECT id FROM carts WHERE user_id=$1',[old.user_id]);if(!cr.rowCount)continue;const cid=cr.rows[0].id;await c.query('UPDATE carts SET restaurant_id=$1,version=$2,constraints=$3 WHERE id=$4',[old.restaurant_id,old.version,JSON.stringify(JSON.parse(old.constraints??'{}')),cid]);for(const l of JSON.parse(old.lines??'[]')){await c.query('INSERT INTO cart_items(cart_id,dish_id,quantity) VALUES($1,$2,$3) ON CONFLICT(cart_id,dish_id) DO NOTHING',[cid,l.dish_id,l.quantity]);cartLines++;}}
for(const o of orders){const owner=await c.query('SELECT address FROM addresses WHERE user_id=$1',[o.user_id]);if(!owner.rowCount)continue;const created=new Date(Number(o.created_at));await c.query('INSERT INTO orders(id,user_id,restaurant_id,total,status,address_snapshot,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING',[o.id,o.user_id,o.restaurant_id,o.total,o.status,owner.rows[0].address,created]);for(const l of JSON.parse(o.lines??'[]')){await c.query('INSERT INTO order_items(order_id,dish_id,dish_name,unit_price,quantity,line_total) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(order_id,dish_id) DO NOTHING',[o.id,l.dish_id,l.name,l.price,l.quantity,l.line_total]);orderLines++;}for(const ev of JSON.parse(o.events??'[]'))await c.query('INSERT INTO order_status_history(order_id,status,occurred_at) VALUES($1,$2,$3) ON CONFLICT(order_id,status,occurred_at) DO NOTHING',[o.id,ev.status,new Date(Number(ev.at))]);ordersSeen++;}
for(const p of previews){await c.query('INSERT INTO order_confirmations(id,user_id,cart_version,profile_version,snapshot,stage,expires_at,used) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING',[p.id,p.user_id,p.cart_version,p.profile_version,p.snapshot,p.stage,new Date(Number(p.expires_at)),Boolean(p.used)]);confirmations++;}
});const counts=await pool.query(`SELECT (SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM carts) carts,(SELECT count(*)::int FROM cart_items) cart_items,(SELECT count(*)::int FROM orders) orders,(SELECT count(*)::int FROM order_items) order_items`);console.log(JSON.stringify({sqliteReadOnly:true,legacyUsers:usersSeen,legacyCartLines:cartLines,legacyOrders:ordersSeen,legacyOrderLines:orderLines,legacyConfirmations:confirmations,neonCounts:counts.rows[0],sourceFilePreserved:true},null,2));await pool.end();
