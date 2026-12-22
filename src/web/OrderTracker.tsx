import React, { useEffect, useState } from 'react';
import './tracker.css';

const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
const names = ['Placed', 'Accepted', 'Preparing', 'On the way', 'Delivered'];
type Snapshot = {
  order_id: string;
  status: (typeof stages)[number] | 'CANCELLED';
  timestamps: { status: string; at: string }[];
  can_cancel: boolean;
};
type Props = {
  token: string;
  orderId: string;
  disabled: boolean;
  send: (message: string) => Promise<void>;
};

export function OrderTracker({ token, orderId, send, disabled }: Props) {
  const [order, setOrder] = useState<Snapshot | null>(null);
  const [connection, setConnection] = useState('Connecting…');
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let backoff = 1000;
    async function listen() {
      try {
        const response = await fetch('/api/orders/' + encodeURIComponent(orderId) + '/events', {
          headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
          signal,
          cache: 'no-store',
        });
        if (response.status === 401 || response.status === 404) {
          setConnection(response.status === 401 ? 'Session expired' : 'Order unavailable');
          setOrder(null);
          return;
        }
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get('content-type')?.startsWith('text/event-stream')
        )
          throw new Error('Tracking unavailable');
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer = (buffer + value).replace(/\r\n/g, '\n');
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const data = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!data) continue;
            const state: Snapshot = JSON.parse(data.slice(6));
            if (state.order_id !== orderId || signal.aborted) return;
            setOrder(state);
            backoff = 1000;
            if (state.status === 'DELIVERED' || state.status === 'CANCELLED') {
              setConnection('Complete');
              return;
            }
            setConnection('Live');
          }
        }
      } catch {
        // A fresh stream starts with a full owner-scoped snapshot.
      }
      if (!signal.aborted) {
        setConnection('Reconnecting…');
        retry = setTimeout(listen, backoff);
        backoff = Math.min(15000, backoff * 2);
      }
    }
    void listen();
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [token, orderId]);

  const cancelled = order?.status === 'CANCELLED';
  const current = stages.findIndex((s) => s === order?.status);
  return (
    <section className="tracker" aria-label="Order tracking">
      <div className="tracker-heading">
        <div>
          <small>Simulated order · {orderId}</small>
          <strong role="status">{cancelled ? 'Cancelled' : (names[current] ?? 'Checking order…')}</strong>
        </div>
        <span className={connection === 'Live' ? 'live' : ''}>{connection}</span>
      </div>
      {order && !cancelled && (
        <>
          <ol>
            {stages.map((stage, i) => {
              const at = order.timestamps.find((t) => t.status === stage)?.at;
              return (
                <li
                  key={stage}
                  className={i <= current ? 'reached' : ''}
                  aria-current={i === current ? 'step' : undefined}
                >
                  {names[i]}
                  {at && (
                    <time dateTime={at}>
                      {new Date(at).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: false,
                      })}
                    </time>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="tracker-actions">
            <small>3-minute demo · Times shown in your local time</small>
            {order.can_cancel &&
              (confirm ? (
                <div>
                  <button
                    disabled={disabled}
                    onClick={() => {
                      setConfirm(false);
                      void send('Cancel order ' + orderId);
                    }}
                  >
                    Confirm cancellation
                  </button>
                  <button onClick={() => setConfirm(false)}>Keep order</button>
                </div>
              ) : (
                <button disabled={disabled} onClick={() => setConfirm(true)}>
                  Cancel order
                </button>
              ))}
          </div>
        </>
      )}
    </section>
  );
}
