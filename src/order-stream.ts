import type { Response } from 'express';
import { setTimeout as sleep } from 'node:timers/promises';
import { query } from './db.js';
import { track } from './lifecycle.js';
import { CommerceError } from './commerce-error.js';

// The browser sends the bearer header with fetch. No token goes into a URL.
export async function streamOrder(req: any, res: Response) {
  const { userId, sessionId } = req;
  const orderId = req.params.id;
  const stop = new AbortController();
  res.once('close', () => stop.abort());
  try {
    let previous = '';
    while (!stop.signal.aborted) {
      if (previous) {
        const active = await query(
          'SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at>clock_timestamp()',
          [sessionId, userId],
        );
        if (!active.rowCount) break;
      }
      const snapshot = await track(userId, orderId);
      if (stop.signal.aborted) break;
      if (!res.headersSent) {
        res.set({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders();
      }
      if (snapshot.status !== previous) {
        res.write('event: order\ndata: ' + JSON.stringify(snapshot) + '\n\n');
        previous = snapshot.status;
      } else res.write(': heartbeat\n\n');
      if (previous === 'DELIVERED' || previous === 'CANCELLED') break;
      await sleep(5000, undefined, { signal: stop.signal });
    }
  } catch (error) {
    if (!stop.signal.aborted && !res.headersSent) {
      const missing = error instanceof CommerceError && error.status === 404;
      res.status(missing ? 404 : 503).json({ error: missing ? 'not_found' : 'stream_unavailable' });
      return;
    }
  }
  if (!res.destroyed) res.end();
}
