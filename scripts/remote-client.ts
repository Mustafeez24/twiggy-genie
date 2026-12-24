import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    revision: { type: 'string' },
    release: { type: 'boolean' },
    expiry: { type: 'boolean' },
    'proof-only': { type: 'boolean' },
    mode: { type: 'string' },
  },
});
const base = new URL(values.base || process.env.PUBLIC_BASE_URL || 'http://localhost:3000');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
if (
  (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search ||
  base.hash
)
  throw new Error('Use an HTTPS origin or local development origin.');
const clients: Client[] = [];

async function http(
  path: string,
  token?: string,
  body?: object,
  accept = 'application/json',
  expected = 200,
) {
  const response = await fetch(new URL(path, base), {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(path === '/api/ready' ? 100000 : 30000),
    headers: {
      accept,
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (
    response.status !== expected ||
    (accept === 'application/json' && response.headers.get('content-type')?.includes('text/html'))
  ) {
    const kind = response.headers.get('content-type')?.includes('text/html')
      ? 'HTML instead of API data. Check the host access or verification screen.'
      : 'Unexpected HTTP response.';
    console.error('HTTP', response.status, path.split('/').slice(0, 3).join('/'), kind);
    await response.body?.cancel();
    throw Error('Service contract unavailable');
  }
  return response;
}
// Read-only gate. No user, token, LLM or voice request is made here.
export async function verifyRevision(ready: { revision: unknown }, checkPage: boolean) {
  const revision = ready.revision;
  assert(revision === null || (typeof revision === 'string' && /^[a-f0-9]{7}$/.test(revision)));
  if (values.revision !== undefined) {
    assert(/^(?:[a-f0-9]{7}|[a-f0-9]{40})$/i.test(values.revision));
    assert(revision === values.revision.slice(0, 7).toLowerCase());
  } else if (!local && values['proof-only']) {
    throw Error('Supply the expected deployed Git revision');
  }
  if (checkPage) {
    const response = await http('/', undefined, undefined, 'text/html');
    assert(response.headers.get('content-type')?.includes('text/html'));
    const html = await response.text();
    assert(html.includes('id="root"') && html.includes('src="/assets/'));
    const stamps = [...html.matchAll(/<meta name="twiggy-revision" content="([a-z0-9]+)"\s*\/?>/g)];
    assert(stamps.length === 1 && stamps[0][1] === (revision ?? 'unversioned'), 'Stale UI build');
  }
  return revision ?? 'unversioned';
}
export const profile = { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 500 };
async function issue(p = profile) {
  const data = await (await http('/api/eval/token', undefined, p)).json();
  assert.deepEqual(Object.keys(data), ['token']);
  assert(typeof data.token === 'string' && data.token.length > 10);
  return data.token as string;
}
async function connect(token: string) {
  const client = new Client({ name: 'twiggy-release-client', version: '1.0.0' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + token } },
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ]);
  assert(tools.find((t) => t.name === 'place_order')?.inputSchema.required?.includes('confirmation_id'));
  assert(
    tools.every(
      (t) =>
        t.inputSchema.type === 'object' &&
        t.outputSchema?.type === 'object' &&
        t.outputSchema.properties?.result &&
        typeof t.outputSchema.properties.result === 'object' &&
        ('type' in t.outputSchema.properties.result || 'anyOf' in t.outputSchema.properties.result),
    ),
  );
  async function call(name: string, args: Record<string, unknown> = {}, blocked: boolean | string = false) {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 20000 });
    if (blocked) {
      assert.equal(r.isError, true);
      if (typeof blocked === 'string') {
        const part = (r.content as any[])[0];
        assert(part.type === 'text' && JSON.parse(part.text).error === blocked);
      }
      return;
    }
    assert(
      !r.isError &&
        r.structuredContent &&
        typeof r.structuredContent === 'object' &&
        'result' in r.structuredContent,
    );
    return r.structuredContent.result as any;
  }
  assert.equal((await call('view_cart')).lines.length, 0);
  return call;
}
async function orderCount(token: string) {
  return (await (await http('/api/orders', token)).json()).orders.length;
}
export { values, base, http, issue, connect, orderCount };
export async function disconnect() {
  await Promise.allSettled(clients.map((c) => c.close()));
}
