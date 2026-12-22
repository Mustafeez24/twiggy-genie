import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeAll } from 'vitest';
import { app as handler } from '../src/server-pg.js';

// Supertest otherwise creates and closes a listener per request. The same
// listener also carries the agent's loopback MCP connections. Give each
// isolated test file one listener and release its sockets only at teardown.
export const app = createServer(handler);
beforeAll(async () => {
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
});
afterAll(async () => {
  if (!app.listening) return;
  const closed = once(app, 'close');
  app.close();
  app.closeAllConnections();
  await closed;
});
