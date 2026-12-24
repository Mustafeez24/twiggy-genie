import 'dotenv/config';
import { spawn, ChildProcess } from 'node:child_process';
const port = 3137,
  base = `http://127.0.0.1:${port}`;
let server: ChildProcess | undefined;
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server-pg.ts'], {
    env: {
      ...process.env, PORT: String(port), NODE_ENV: 'development', TWIGGY_NO_MODEL: '1',
      GOOGLE_API_KEY: '', GEMINI_API_KEY: '', SARVAM_API_KEY: '',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('PostgreSQL app server did not become healthy.');
}
function stop() {
  if (server && !server.killed) server.kill();
  server = undefined;
}
try {
  await start();
  const issued = await fetch(`${base}/api/eval/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    }),
    token = ((await issued.json()) as any).token,
    headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const added = await fetch(`${base}/api/cart/items`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dish_id: 'D0001' }),
  });
  if (!added.ok) throw new Error('Could not create persistence fixture.');
  const p = await fetch(`${base}/api/order/preview`, { method: 'POST', headers }),
    preview = (await p.json()) as any;
  if (!p.ok || !preview.confirmation_id) throw new Error('Missing preview.');
  const place = () =>
    fetch(base + '/api/order/place', {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
  // Discard both response bodies. Recover the outcome only from saved receipts.
  const responses = await Promise.all([place(), place()]);
  if (responses.filter((r) => r.ok).length !== 1 || responses.filter((r) => r.status === 400).length !== 1)
    throw new Error('Expected one successful write and one rejection.');
  await Promise.all(responses.map((r) => r.body?.cancel()));
  stop();
  await new Promise((r) => setTimeout(r, 500));
  await start();
  const retry = await place();
  if (retry.status !== 400 || ((await retry.json()) as any).error !== 'invalid_confirmation')
    throw new Error('Replayed approval was not rejected after restart.');
  const receipts = await fetch(base + '/api/orders', { headers });
  const saved = ((await receipts.json()) as any).orders;
  if (
    !receipts.ok ||
    saved.length !== 1 ||
    saved[0].total !== 343 ||
    saved[0].lines.length !== 1 ||
    saved[0].lines[0].dish_id !== 'D0001' ||
    saved[0].lines[0].quantity !== 1
  )
    throw new Error('Expected one matching durable receipt.');
  const order = { order_id: saved[0].id };
  const tracked = await fetch(`${base}/api/orders/${order.order_id}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    state = (await tracked.json()) as any;
  if (
    !tracked.ok ||
    state.order_id !== order.order_id ||
    state.timestamps?.[0]?.status !== 'PLACED' ||
    state.timestamps.at(-1).status !== state.status
  )
    throw new Error('Order was not available after server restart.');
  console.log(
    JSON.stringify({
      serverRestarted: true,
      persistedOrder: true,
      status: state.status,
      persistedCount: saved.length,
      replayRejected: true,
      confirmationIdOmitted: true,
    }),
  );
} finally {
  stop();
}
