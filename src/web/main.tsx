import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { OrderTracker } from './OrderTracker.js';

type Message = { role: 'user' | 'assistant'; text: string };
type Review = { turn: string; stage: number; expires: number };
type Cart = {
  lines: { dish_id: string; name: string; quantity: number; line_total: number }[];
  total: number;
  eta_minutes: number;
  restaurant_id: string;
};
type Trace = { step: number; tool: string; state: string; duration_ms?: number };

function App() {
  const [token, setToken] = useState(localStorage.getItem('twiggy-token') ?? '');
  const [orderId, setOrderId] = useState<string>('');
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [partial, setPartial] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [busy, setBusy] = useState(false);
  const [trace, setTrace] = useState<Trace[]>([]);
  const [notice, setNotice] = useState('');
  const conversation = useRef<HTMLDivElement>(null);

  async function enter() {
    const response = await fetch('/api/eval/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    });
    if (!response.ok) throw new Error('Could not start a demo. Check database readiness.');
    const { token: next } = await response.json();
    setToken(next);
    localStorage.setItem('twiggy-token', next);
    return next as string;
  }

  function forget() {
    localStorage.removeItem('twiggy-token');
    setToken('');
    setOrderId('');
    setMessages([]);
    setCart(null);
    setTrace([]);
    setReview(null);
  }

  async function load(t: string) {
    const headers = { Authorization: 'Bearer ' + t };
    const [c, h] = await Promise.all(
      ['/api/cart', '/api/chat/history'].map((path) => fetch(path, { headers })),
    );
    if (c.status === 401 || h.status === 401) {
      forget();
      throw new Error('Your demo expired. Start a fresh demo to continue.');
    }
    if (!c.ok || !h.ok) throw new Error('Could not restore your session. Try refreshing.');
    const data = await h.json();
    setOrderId(data.order_id ?? '');
    setMessages(data.messages);
    setReview(data.review);
    setCart(await c.json());
  }

  useEffect(() => {
    if (token) {
      setBusy(true);
      load(token)
        .catch((e) => setNotice(e.message))
        .finally(() => setBusy(false));
    }
  }, []);
  useEffect(() => {
    const el = conversation.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, partial, trace, review]);
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(
      () => {
        setReview(null);
        setNotice('Review expired. Review the cart again before confirming.');
      },
      Math.max(0, review.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [review]);

  async function demo() {
    setBusy(true);
    setNotice('');
    try {
      if (token) {
        await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        forget();
      } else await load(await enter());
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send(message: string) {
    message = message.trim();
    if (busy || !message) return;
    setBusy(true);
    setTrace([]);
    setNotice('');
    setPartial('');
    setText('');
    setMessages((old) => [...old, { role: 'user', text: message }]);
    const approved = review?.turn;
    setReview(null);
    try {
      const t = token || (await enter());
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + t,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({ message, review: approved }),
        signal: AbortSignal.timeout(65000),
      });
      if (response.status === 401) {
        forget();
        throw new Error('Demo expired. Start a new demo.');
      }
      if (!response.ok || !response.body)
        throw new Error('Request interrupted. Refresh to check the latest cart.');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '',
        complete = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === 'tool')
            setTrace((old) => [...old.filter((e) => e.step !== event.step), event]);
          if (event.type === 'text') setPartial((old) => old + event.text);
          if (event.cart) setCart(event.cart);
          if (event.type === 'done') {
            complete = true;
            if (event.order_id) setOrderId(event.order_id);
            setReview(event.review);
            setMessages((old) => [...old, { role: 'assistant', text: event.reply }]);
          }
        }
      }
      if (!complete) throw new Error('Connection interrupted. Refresh before trying again.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setPartial('');
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header>
        <div className="brand">
          <span className="mark">t</span> twiggy <b>genie</b>
        </div>
        <span className="sim">SIMULATED ORDERING</span>
        <button className="profile" disabled={busy} onClick={demo}>
          {token ? 'Sign out' : 'Try a demo'}
        </button>
      </header>
      <section className="intro">
        <div className="eyebrow">BENGALURU · DEMO PROFILE</div>
        <h1>
          What are you <em>craving?</em>
        </h1>
        <p>Vegetarian · Avoiding peanuts · ₹500 budget</p>
      </section>
      <section className="workspace">
        <div className="chat card">
          <div className="section-head">
            <strong>
              <span className="spark">✳</span>Genie
            </strong>
            <span className="online">{busy ? 'WORKING…' : '● READY'}</span>
          </div>
          <div className="conversation" ref={conversation} aria-live="polite">
            {!messages.length && (
              <div className="hello">
                <span className="bot">✳</span>
                <div>
                  <b>What sounds good today?</b>
                  <p>
                    Tell me a dish, a budget or how soon you need it. I’ll show you the cart before placing
                    a simulated order.
                  </p>
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'mine' : 'answer'}>
                {m.role === 'assistant' && <span className="bot">✳</span>}
                <p>{m.text}</p>
              </div>
            ))}
            {partial && (
              <div className="answer">
                <p>{partial}</p>
              </div>
            )}
            {trace.length > 0 && (
              <details className="trace" open={busy}>
                <summary>
                  Tool activity <span>{trace.length} calls</span>
                </summary>
                {trace.map((e) => (
                  <div key={e.step}>
                    {e.tool.replaceAll('_', ' ')} · {e.state}
                    {e.duration_ms != null ? ' · ' + e.duration_ms + ' ms' : ''}
                  </div>
                ))}
              </details>
            )}
          </div>
          {token && orderId && (
            <OrderTracker
              key={orderId}
              token={token}
              orderId={orderId}
              disabled={busy || !!review}
              send={send}
            />
          )}
          {notice && (
            <p className="notice" role="alert">
              {notice}
            </p>
          )}
          {review ? (
            <div className="approvals">
              <button disabled={busy} onClick={() => send(review.stage === 2 ? 'yes again' : 'yes')}>
                {review.stage === 2
                  ? 'Confirm again'
                  : review.stage === 1
                    ? 'Continue to second review'
                    : 'Confirm order'}{' '}
                · ₹{cart?.total}
              </button>
              <button disabled={busy} onClick={() => send('no')}>
                No, keep cart
              </button>
            </div>
          ) : (
            <div className="suggestions">
              {['Spicy under ₹300', 'Find Jain food', 'Show masala dosa'].map((s) => (
                <button key={s} disabled={busy} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <input
              aria-label="Message Genie"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Tell Genie what you’re craving…"
              maxLength={1200}
            />
            <button aria-label="Send message" disabled={busy || !text.trim()} className="send">
              {busy ? '…' : '↑'}
            </button>
          </form>
          <small className="hint">Check ingredient labels. Cross-contact information is unavailable.</small>
        </div>
        <aside className="side">
          <div className="card cart">
            <div className="section-head">
              <div>
                <strong>Your cart</strong>
                <small>{cart?.restaurant_id || 'Updates as you decide'}</small>
              </div>
              <span className="bag">▱</span>
            </div>
            {!cart?.lines.length ? (
              <div className="empty">
                <div className="plate">◉</div>
                <b>Your cart is empty</b>
                <p>Choose a suggestion or ask Genie to add a dish.</p>
              </div>
            ) : (
              <>
                <div className="lines">
                  {cart.lines.map((l) => (
                    <div className="line" key={l.dish_id}>
                      <div>
                        <b>{l.name}</b>
                        <small>Qty {l.quantity}</small>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => send('Remove ' + l.dish_id)}
                        >
                          Remove
                        </button>
                      </div>
                      <strong>₹{l.line_total}</strong>
                    </div>
                  ))}
                </div>
                <div className="total">
                  <span>Total</span>
                  <b>₹{cart.total}</b>
                </div>
                <small className="estimate">Estimated delivery · {cart.eta_minutes} min</small>
                <button className="review" disabled={busy || !!review} onClick={() => send('Review order')}>
                  {review ? 'Review in chat' : 'Review order →'}
                </button>
              </>
            )}
          </div>
          <div className="privacy">Orders are simulated. Nothing is purchased.</div>
        </aside>
      </section>
      <footer>
        Twiggy Genie<span>India AI Open 2026</span>
      </footer>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
