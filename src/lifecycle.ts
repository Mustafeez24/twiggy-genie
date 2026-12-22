import { transaction } from './db.js';
import { CommerceError } from './commerce-error.js';

// The demo clock is independent of the delivery estimate displayed on the menu.
const stages = [
  ['PLACED', 0],
  ['ACCEPTED', 15],
  ['PREPARING', 120],
  ['OUT_FOR_DELIVERY', 150],
  ['DELIVERED', 180],
] as const;
type Status = (typeof stages)[number][0] | 'CANCELLED';
type Change = { status: Status; at: Date };
type Order = { status: Status; created_at: Date };

export function transitions(order: Order, now: Date) {
  const i = stages.findIndex(([name]) => name === order.status);
  if (i < 0) return []; // Cancellation is terminal.
  return stages
    .slice(i + 1)
    .map(([status, seconds]) => ({ status, at: new Date(order.created_at.getTime() + seconds * 1000) }))
    .filter((change) => change.at <= now);
}

// Every reader, scheduled tick and cancellation uses the same owner-scoped row lock.
// Late requests record missed transitions at their original due times.
async function reconcile(userId: string, orderId: string, cancel = false) {
  return transaction(async (tx) => {
    const order = (
      await tx.query<Order>('SELECT status,created_at FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [
        orderId,
        userId,
      ])
    ).rows[0];
    if (!order) throw new CommerceError('not_found', 'Order not found.', 404);
    // Read time after acquiring the lock, including any time spent waiting for another request.
    const now: Date = (await tx.query('SELECT clock_timestamp() AS current_time_db')).rows[0]
      .current_time_db;
    const changes: Change[] = transitions(order, now);
    let status: Status = changes.at(-1)?.status ?? order.status;
    const canCancel = status === 'PLACED' || status === 'ACCEPTED';
    if (cancel && canCancel) {
      status = 'CANCELLED';
      changes.push({ status, at: now });
    }
    if (changes.length) {
      await tx.query('UPDATE orders SET status=$1 WHERE id=$2 AND user_id=$3', [status, orderId, userId]);
      await tx.query(
        `INSERT INTO order_status_history(order_id,status,occurred_at)
        SELECT $1, x.status, x.at FROM jsonb_to_recordset($2::jsonb) AS x(status text, at timestamptz)
        ORDER BY x.at`,
        [orderId, JSON.stringify(changes)],
      );
    }
    const history = await tx.query<Change>(
      'SELECT status,occurred_at AS at FROM order_status_history WHERE order_id=$1 ORDER BY occurred_at,id',
      [orderId],
    );
    const next = stages[stages.findIndex(([s]) => s === status) + 1];
    const delay =
      status === 'CANCELLED' || !next
        ? null
        : Math.max(1, order.created_at.getTime() + next[1] * 1000 - now.getTime());
    return {
      delay,
      snapshot: {
        order_id: orderId,
        status,
        timestamps: history.rows.map(({ status, at }) => ({ status, at: at.toISOString() })),
        can_cancel: status === 'PLACED' || status === 'ACCEPTED',
        cancel_until: new Date(order.created_at.getTime() + 120000).toISOString(),
      },
    };
  });
}

export async function track(userId: string, orderId: string) {
  return (await reconcile(userId, orderId)).snapshot;
}

export async function cancelOrder(userId: string, orderId: string) {
  const { snapshot } = await reconcile(userId, orderId, true);
  // Reject outside the transaction so that any catch-up events stay committed.
  if (snapshot.status !== 'CANCELLED')
    throw new CommerceError('not_cancellable', 'Cancellation closes when preparation begins.', 409);
  return snapshot;
}

// Timers are only wake-up hints. A restart cannot reset the timeline.
export function scheduleOrder(userId: string, orderId: string, delay = 15000) {
  const timer = setTimeout(async () => {
    try {
      const result = await reconcile(userId, orderId);
      if (result.delay !== null) scheduleOrder(userId, orderId, result.delay);
    } catch {
      // Tracking and streaming will reconcile the next read even after an outage.
      console.warn('[orders] Scheduled check deferred until the next read.');
    }
  }, delay);
  timer.unref();
}
