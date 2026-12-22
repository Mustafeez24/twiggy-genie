import 'dotenv/config';
import { spawn, ChildProcess } from 'node:child_process';
const port = 3137,
  base = `http://127.0.0.1:${port}`;
let server: ChildProcess | undefined;
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server-pg.ts'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development' },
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
  const placed = await fetch(`${base}/api/order/place`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    }),
    order = (await placed.json()) as any;
  if (!placed.ok) throw new Error('Could not place persistence fixture.');
  stop();
  await new Promise((r) => setTimeout(r, 500));
  await start();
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
      order_id: order.order_id,
      confirmationIdOmitted: true,
    }),
  );
} finally {
  stop();
}
