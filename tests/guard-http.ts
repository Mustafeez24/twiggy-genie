// Each suite owns its PostgreSQL schema, HTTP listener and rate-limit window.
import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as store from './guard-store.js';
import { app } from '../src/server-pg.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.GOOGLE_API_KEY = '';
  process.env.GEMINI_API_KEY = '';
});
vi.mock('../src/db.js', () => import('./guard-store.js'));

let server: Server;
export let url: string;
const clients: Client[] = [];
const standard = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 };
beforeAll(async () => {
  await store.initialize();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No HTTP port');
  url = 'http://127.0.0.1:' + address.port;
}, 60000);
afterEach(async () => {
  await Promise.allSettled(clients.splice(0).map((c) => c.close()));
});
afterAll(async () => {
  server?.closeAllConnections();
  server?.close();
  await store.dispose();
}, 30000);

export async function connect(token: string) {
  const client = new Client({ name: 'twiggy-guard-check', version: '1' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
      requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
    }),
  );
  return client;
}
type Args = Record<string, unknown>;
export async function customer(overrides: Partial<typeof standard> = {}) {
  const issued = await fetch(url + '/api/eval/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...standard, ...overrides }),
  });
  expect(issued.status).toBe(200);
  const payload = (await issued.json()) as { token: string };
  expect(Object.keys(payload)).toEqual(['token']);
  const token = payload.token;
  const client = await connect(token);
  const headers = {
    authorization: 'Bearer ' + token,
    'content-type': 'application/json',
    'X-Twiggy-No-Model': '1',
  };
  async function api(path: string, body?: Args, method = body ? 'POST' : 'GET') {
    const res = await fetch(url + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    expect(res.status, path).toBe(200);
    return (await res.json()) as any;
  }
  const invoke = (name: string, args: Args = {}, session = client) =>
    session.callTool({ name, arguments: args });
  async function ok(name: string, args: Args = {}) {
    const result = await invoke(name, args);
    expect(Boolean(result.isError), name).toBe(false);
    return (result.structuredContent as { result: any }).result;
  }
  async function blocked(name: string, args: Args, code?: string) {
    const result = await invoke(name, args);
    expect(result.isError, name).toBe(true);
    if (code) expect(JSON.parse((result.content as any[])[0].text).error).toBe(code);
  }
  const add = (dish_id: string, quantity = 1) => ok('add_to_cart', { dish_id, quantity });
  const preview = () => ok('preview_order');
  const place = (confirmation_id: string, second_approval = false) =>
    ok('place_order', { confirmation_id, second_approval });
  const orders = async () => (await api('/api/orders')).orders;
  const cart = () => api('/api/cart');
  const chat = async (message: string) => {
    const reply = await api('/api/chat', { message });
    expect(reply.usage.calls).toBe(0);
    return reply;
  };
  async function unchanged(name: string, args: Args, code?: string) {
    const before = await cart();
    await blocked(name, args, code);
    expect(await cart()).toEqual(before);
    expect(await orders()).toHaveLength(0);
  }
  async function buy() {
    await add('D0001');
    const p = await preview();
    return (await place(p.confirmation_id)).order_id;
  }
  return {
    client,
    token,
    headers,
    api,
    invoke,
    ok,
    blocked,
    add,
    preview,
    place,
    orders,
    cart,
    chat,
    unchanged,
    buy,
  };
}
