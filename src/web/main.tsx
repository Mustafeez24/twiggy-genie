import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import {
  MapPin,
  Mic,
  Languages,
  SunMoon,
  History,
  ChevronDown,
  ArrowUp,
  ArrowUpRight,
  Clock3,
  Flame,
  IndianRupee,
  ShoppingBag,
  UserRound,
  Plus,
  Utensils,
  ShieldCheck,
  LoaderCircle,
  SlidersHorizontal,
  RotateCcw,
  Activity,
} from 'lucide-react';
import { Account, auth, defaults, Modal, type Mode, type Profile } from './Account.js';
import { Cart, Settings, type CartData } from './Cart.js';
import type { Preferences } from '../preferences.js';
import { Mark } from './Art.js';
import { ChatHistory, type ArchivedChat } from './ChatHistory.js';
import { OrderTracker } from './OrderTracker.js';
import './style.css';
import { Listen, VoiceDialog } from './Voice.js';

type Message = { role: 'user' | 'assistant'; text: string; alternative?: string };
type Review = { turn: string; stage: number; expires: number };
type Trace = { step: number; tool: string; state: string; duration_ms?: number };
type Choice = {
  restaurant_id: string;
  servings?: number;
  id: string;
  name: string;
  restaurant_name: string;
  price: number;
  eta_minutes: number;
  rating?: number;
  spice_level: number;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
};
const key = 'twiggy-token';
const stamp = document.querySelector<HTMLMetaElement>('meta[name="twiggy-revision"]')?.content;
const buildLabel = stamp && /^[a-f0-9]{7}$/.test(stamp) ? 'Build ' + stamp : 'Build details';
const samples = [
  { photo: 'masala-dosa.webp', title: 'Masala dosa', prompt: 'Show masala dosa' },
  { photo: 'chilli-paneer.jpg', title: 'Chilli paneer', prompt: 'Show chilli paneer' },
  { photo: 'hakka-noodles.jpg', title: 'Hakka noodles', prompt: 'Show hakka noodles' },
] as const;

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(key) || localStorage.getItem(key) || '');
  const [sarvam, setSarvam] = useState(false);
  const [recording, openVoice] = useState(false);
  const [autoSearch, setAutoSearch] = useState(true);
  useEffect(() => {
    void fetch('/api/voice/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((v) => setSarvam((v.sarvam ?? v).enabled === true || (v.sarvam ?? v).reason === 'request_limit'))
      .catch(() => {});
  }, []);
  const [profile, setProfile] = useState<Profile>(defaults);
  const [modal, setModal] = useState<Mode | 'cart' | 'new' | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [cart, setCart] = useState<CartData | null>(null);
  const [busy, setBusy] = useState(true);
  const [archives, setArchives] = useState<ArchivedChat[]>([]);
  const lastActivity = useRef(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const [orderId, setOrderId] = useState('');
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [partial, setPartial] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [plannerNote, setPlannerNote] = useState('');
  const [trace, setTrace] = useState<Trace[]>([]);
  const [notice, setNotice] = useState('');
  const conversation = useRef<HTMLDivElement>(null);

  function clear() {
    openVoice(false);
    setMessages([]);
    setArchives([]);
    setCart(null);
    setOrderId('');
    setReview(null);
    setTrace([]);
    setPlannerNote('');
    setChoices([]);
    setNotice('');
    setPartial('');
    setText('');
    setProfile(defaults);
  }
  function forget() {
    clear();
    setToken('');
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
    setModal(null);
  }
  async function logout() {
    setBusy(true);
    try {
      const r = await fetch('/api/auth/logout', { method: 'POST', headers: auth(token) });
      if (!r.ok && r.status !== 401) throw Error();
      forget();
    } catch {
      setModal(null);
      setNotice('Sign out failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function enter(p: Preferences = defaults): Promise<string> {
    const r = await fetch('/api/demo/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Twiggy-Demo': '1' },
      body: JSON.stringify({ diet: p.diet, city: p.city, allergens: p.allergens, budget: p.budget }),
    });
    if (!r.ok) throw Error('Could not start the demo. Please try again.');
    const t = (await r.json()).token;
    if (p.address.trim()) {
      const a = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { ...auth(t), 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: p.address.trim() }),
      });
      if (!a.ok) throw Error('Could not save this delivery address.');
    }
    return t;
  }
  function remember(t: string) {
    setToken(t);
    sessionStorage.setItem(key, t);
    localStorage.removeItem(key);
  }
  async function load(t: string, startFresh = false) {
    if (startFresh) {
      const r = await fetch('/api/chat/new', { method: 'POST', headers: auth(t) });
      if (r.status === 401) {
        forget();
        throw Error('Session expired. Sign in again or try a fresh demo.');
      }
      if (!r.ok)
        throw Error(
          r.status === 409
            ? 'Your previous request is still finishing. Refresh shortly.'
            : 'Could not start a chat. Please refresh.',
        );
    }
    const [p, h, c] = await Promise.all(
      ['/api/profile', '/api/chat/history', '/api/cart'].map((path) =>
        fetch(path, { headers: auth(t), cache: 'no-store' }),
      ),
    );
    if ([p, h, c].some((r) => r.status === 401)) {
      forget();
      throw Error('Session expired. Sign in again or try a fresh demo.');
    }
    if (!p.ok || !h.ok || !c.ok) throw Error('Could not load your account. Please refresh.');
    const [preferences, history, basket] = await Promise.all([p.json(), h.json(), c.json()]);
    if (t !== token && token)
      await fetch('/api/auth/logout', { method: 'POST', headers: auth(token) }).catch(() => {});
    clear();
    remember(t);
    setProfile(preferences);
    setMessages(history.messages);
    setArchives(history.archives ?? []);
    lastActivity.current = Date.now();
    setCart(basket);
    setChoices(history.choices ?? []);
    setOrderId(history.order_id ?? '');
    setReview(history.review);
    setModal(null);
  }
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try {
      await task();
    } catch (err) {
      setModal(null);
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function newChat() {
    if (!token) return;
    await run(() => load(token, true));
  }
  useEffect(() => {
    void run(async () => {
      if (token) return load(token, true);
      const r = await fetch('/api/demo/resume', {
        method: 'POST',
        headers: { 'X-Twiggy-Demo': '1' },
        cache: 'no-store',
      });
      if (r.status === 200) await load((await r.json()).token, true);
      else if (![204, 401].includes(r.status))
        throw Error('Unable to restore your demo. You can start a new one.');
    });
  }, []);
  // A tab can stay open for hours. On return, leave drafts and open dialogs alone.
  useEffect(() => {
    if (!token || busy || modal || recording || text || !messages.length) return;
    const idleMs = 30 * 60 * 1000;
    const back = () => {
      if (
        document.hidden ||
        document.querySelector('dialog[open]') ||
        Date.now() - lastActivity.current < idleMs
      )
        return;
      lastActivity.current = Date.now();
      void newChat();
    };
    const timer = window.setTimeout(back, Math.max(0, lastActivity.current + idleMs - Date.now()) + 50);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('pageshow', back);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('pageshow', back);
    };
  }, [token, busy, modal, recording, text, messages]);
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

  async function send(message: string, voiceSearch = false) {
    message = message.trim();
    if (busy || !message) return;
    lastActivity.current = Date.now();
    setModal(null);
    setChoices([]);
    setBusy(true);
    setTrace([]);
    setPlannerNote('');
    setNotice('');
    setPartial('');
    setText('');
    setMessages((old) => [...old, { role: 'user', text: message }]);
    const approved = review?.turn;
    setReview(null);
    try {
      const t = token || (await enter());
      if (!token) remember(t);
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + t,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
          'X-Twiggy-Allow-Backup': '1',
        },
        body: JSON.stringify(voiceSearch ? { message, voiceSearch: true } : { message, review: approved }),
        signal: AbortSignal.timeout(65000),
      });
      if (response.status === 401) {
        forget();
        throw new Error('Session expired. Sign in or start another demo.');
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
          if (event.type === 'tool') setTrace((old) => [...old.filter((e) => e.step !== event.step), event]);
          if (event.type === 'text') setPartial((old) => old + event.text);
          if (event.cart) setCart(event.cart);
          if (event.type === 'done') {
            complete = true;
            const usage = event.usage;
            if (usage?.calls === 0) setPlannerNote('No model call for this turn');
            else if (usage?.calls > 0) {
              const tokens =
                typeof usage.total_tokens === 'number' ? ' · ' + usage.total_tokens + ' tokens' : '';
              setPlannerNote(
                'Planner · ' +
                  usage.calls +
                  (usage.calls === 1 ? ' attempt' : ' attempts') +
                  (usage.model ? ' · ' + usage.model : '') +
                  tokens,
              );
            }
            if (event.order_id) setOrderId(event.order_id);
            setReview(event.review);
            setChoices(event.choices ?? []);
            setMessages((old) => [
              ...old,
              { role: 'assistant', text: event.reply, alternative: event.alternative },
            ]);
          }
        }
      }
      if (!complete) throw new Error('Connection interrupted. Refresh before trying again.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setPartial('');
      setBusy(false);
      requestAnimationFrame(() => {
        if (window.innerWidth > 740) input.current?.focus({ preventScroll: true });
      });
    }
  }

  const bundleTotal = choices.reduce((sum, d) => sum + d.price * (d.servings ?? 1), 0);
  const canAddAll =
    choices.length > 1 &&
    choices.every((d) => d.restaurant_id === choices[0].restaurant_id) &&
    (!cart?.restaurant_name || cart.restaurant_name === choices[0].restaurant_name) &&
    bundleTotal + (cart?.total ?? 0) <= profile.budget;
  const count = cart?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;
  const edit = () => setModal('profile');
  const cartView = (
    <Cart
      cart={cart}
      disabled={busy}
      review={!!review}
      send={(s) => {
        setModal(null);
        if (review && s === 'Review order') {
          requestAnimationFrame(() => {
            const el = conversation.current;
            if (el) el.scrollTop = el.scrollHeight;
            buttons.current?.scrollIntoView({ block: 'center' });
          });
          return;
        }
        void send(s);
      }}
    />
  );
  const fresh = !messages.length;
  return (
    <>
      <header>
        <nav className="shell">
          <div className="brand">
            <Mark />
            Twiggy<span>Genie</span>
          </div>
          <button className="location" onClick={edit} disabled={busy}>
            <MapPin size={17} />
            {profile.city}
            <ChevronDown size={14} />
          </button>
          <div className="actions">
            {!token ? (
              <>
                <button className="login" onClick={() => setModal('login')} disabled={busy}>
                  Sign in
                </button>
                <button
                  className="primary mini"
                  disabled={busy}
                  onClick={() => void run(async () => load(await enter()))}
                >
                  Try demo <ArrowUpRight size={16} />
                </button>
              </>
            ) : (
              <>
                <button className="login exit" onClick={logout} disabled={busy}>
                  Sign out
                </button>
                <button className="account" onClick={edit} disabled={busy} aria-label="Account settings">
                  <UserRound size={17} />
                  <span>{profile.demo ? 'Demo profile' : 'My profile'}</span>
                  <ChevronDown size={14} />
                </button>
              </>
            )}
          </div>
        </nav>
      </header>
      <main className="shell">
        <div className="mobilePrefs">
          <button disabled={busy} onClick={edit}>
            <MapPin size={15} />
            {profile.city}
          </button>
          <button disabled={busy} onClick={edit}>
            <SlidersHorizontal size={15} />
            Preferences
          </button>
        </div>
        <section className="workspace">
          <ChatHistory key={token ? 'signed' : 'guest'} token={token} chats={archives} busy={busy} />
          <section className={'chat card ' + (fresh ? 'start' : 'active')}>
            <div className="chatTop">
              <div className="badge">
                <Mark />
              </div>
              <div>
                <h2>Genie</h2>
                <div className="availability">
                  <i />
                  {busy ? 'Working…' : 'Food assistant'}
                </div>
              </div>
              <button type="button" className="new" disabled={busy || fresh} onClick={() => setModal('new')}>
                <RotateCcw size={15} />
                New chat
              </button>
            </div>
            {fresh ? (
              <div className="welcome">
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>Tell me your budget, taste or delivery time. I’ll find a match.</p>
                <div className="examples">
                  {samples.map((d) => (
                    <button
                      disabled={busy}
                      key={d.photo}
                      aria-label={d.prompt}
                      onClick={() => send(d.prompt)}
                    >
                      <img className="dish-photo" src={'/dishes/' + d.photo} alt="" />
                      <span>
                        {d.title}
                        <ArrowUpRight size={17} />
                      </span>
                    </button>
                  ))}
                </div>
                <div className="localIdeas">
                  <button disabled={busy} onClick={() => send('Ideas for now')}>
                    <SunMoon size={16} />
                    Ideas for now
                  </button>
                  {token && (
                    <button disabled={busy} onClick={() => send('My usual')}>
                      <History size={16} />
                      My usual
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => {
                      setText('₹300 ke andar spicy veg chahiye, peanut nahi');
                      input.current?.focus();
                    }}
                  >
                    <Languages size={16} />
                    Try Hinglish
                  </button>
                </div>
              </div>
            ) : (
              <div className="conversation" ref={conversation} aria-live="polite">
                {messages.map((m, i) => {
                  const results =
                    i === messages.length - 1 &&
                    m.role === 'assistant' &&
                    choices.length > 0 &&
                    /(?:^|\n)1\. /.test(m.text);
                  return (
                    <div key={i} className={m.role === 'user' ? 'mine' : 'answer'}>
                      {m.role === 'assistant' && (
                        <span className="bot">
                          <Mark />
                        </span>
                      )}
                      {results ? (
                        <div className="results">
                          <p>
                            {m.text.split(/(?:^|\n)1\. /)[0].trimEnd()} {m.text.split('\n').at(-1)}
                          </p>
                          {choices.map((d, n) => (
                            <div className="result" key={d.id}>
                              <div>
                                <strong>
                                  {n + 1}. {(d.servings ?? 1) > 1 ? d.servings + ' × ' : ''}
                                  {d.name}
                                </strong>
                                <span>
                                  {d.restaurant_name} · {d.restaurant_id} · {d.eta_minutes} min
                                  {d.rating != null && ' · ★ ' + d.rating.toFixed(1)}
                                </span>
                                <small>
                                  {d.jain_friendly && d.veg_type === 'veg'
                                    ? 'Jain friendly'
                                    : d.veg_type === 'veg'
                                      ? 'Veg'
                                      : d.veg_type === 'egg'
                                        ? 'Egg'
                                        : 'Non-veg'}{' '}
                                  · Spice {d.spice_level}/5
                                  {d.allergens.length
                                    ? ' · Contains ' +
                                      d.allergens.map((a) => a.replaceAll('_', ' ')).join(', ')
                                    : ''}
                                </small>
                              </div>
                              <div>
                                <b>₹{d.price * (d.servings ?? 1)}</b>
                                <button
                                  disabled={busy}
                                  aria-label={'Add ' + d.name + ' option ' + (n + 1)}
                                  onClick={() => send('Add option ' + (n + 1))}
                                >
                                  <Plus size={14} />
                                  Add
                                </button>
                              </div>
                            </div>
                          ))}
                          {canAddAll && (
                            <div className="localIdeas">
                              <button disabled={busy} onClick={() => send('Add all ' + choices.length)}>
                                <Plus size={14} /> Add all {choices.length} · ₹{bundleTotal}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : m.alternative && i === messages.length - 1 ? (
                        <div>
                          <p>{m.text}</p>
                          <div className="localIdeas">
                            <button disabled={busy} onClick={() => send(m.alternative!)}>
                              {m.alternative}
                              <ArrowUpRight size={15} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p>{m.text}</p>
                      )}
                    </div>
                  );
                })}
                {token && !busy && !recording && !modal && messages.at(-1)?.role === 'assistant' && (
                  <Listen sarvam={sarvam} token={token} reply={messages.at(-1)!.text} />
                )}
                {partial && (
                  <div className="answer">
                    <p>{partial}</p>
                  </div>
                )}
                {busy && !partial && (
                  <div className="working">
                    <LoaderCircle size={16} />
                    Checking your request…
                  </div>
                )}
                {trace.length > 0 && (
                  <details className="trace" open={busy}>
                    <summary>
                      <Activity size={14} />
                      Tool activity · {trace.length} {trace.length === 1 ? 'call' : 'calls'}
                      <ChevronDown size={13} />
                    </summary>
                    {plannerNote && <div>{plannerNote}</div>}
                    {trace.map((e) => (
                      <div key={e.step}>
                        {e.tool.replaceAll('_', ' ')} · {e.state}
                        {e.duration_ms != null ? ' · ' + e.duration_ms + ' ms' : ''}
                      </div>
                    ))}
                  </details>
                )}
              </div>
            )}
            {orderId && token && (
              <OrderTracker
                key={orderId}
                token={token}
                orderId={orderId}
                disabled={busy || !!review}
                send={send}
              />
            )}
            <div className="composer" ref={buttons}>
              {notice && (
                <p className="notice" role="alert">
                  {notice}
                </p>
              )}
              {review ? (
                <div className="approvals">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => send(review.stage === 2 ? 'yes again' : 'yes')}
                  >
                    {review.stage === 2
                      ? 'Confirm again'
                      : review.stage === 1
                        ? 'Continue to second review'
                        : 'Confirm order'}{' '}
                    · ₹{cart?.total}
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => send('no')}>
                    No, keep cart
                  </button>
                </div>
              ) : (
                <div className="suggestions">
                  <button disabled={busy} onClick={() => send('Show me spicy food')}>
                    <Flame />
                    Something spicy
                  </button>
                  <button disabled={busy} onClick={() => send('Find food under ₹300')}>
                    <IndianRupee />
                    Under ₹300
                  </button>
                  <button disabled={busy} onClick={() => send('Find a meal within 30 minutes')}>
                    <Clock3 />
                    In 30 min
                  </button>
                </div>
              )}
              <form
                className="prompt"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text);
                }}
              >
                <input
                  ref={input}
                  aria-label="Message Genie"
                  readOnly={busy}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={busy ? 'Please wait for Genie…' : 'Ask Genie for a dish or meal…'}
                  maxLength={1200}
                />
                <button
                  className="micButton"
                  type="button"
                  disabled={busy || !!text.trim()}
                  aria-label="Voice input"
                  title={text.trim() ? 'Finish your draft first' : 'Talk to Genie'}
                  onClick={async () => {
                    if (!token)
                      await run(async () => {
                        const t = await enter();
                        remember(t);
                        openVoice(true);
                      });
                    else openVoice(true);
                  }}
                >
                  <Mic size={19} />
                </button>
                <button aria-label="Send message" className="send" disabled={busy || !text.trim()}>
                  {busy ? <LoaderCircle className="spin" /> : <ArrowUp />}
                </button>
              </form>
              <small className="hint">
                <ShieldCheck size={14} />
                {token
                  ? 'Genie checks your diet, allergens and budget.'
                  : 'Your demo stays on this browser for up to 24 hours. Sign out on shared devices.'}
              </small>
            </div>
          </section>
          <aside>
            {cartView}
            <Settings profile={profile} disabled={busy} edit={edit} />
          </aside>
        </section>
        <footer>
          <span>
            <Utensils size={14} />
            Simulated ordering · No real purchases
          </span>
          <span>Menu labels only. Cross-contact information is unavailable.</span>
          <a href="/api/ready" target="_blank" rel="noopener noreferrer" title="Open service readiness in a new tab">
            {buildLabel}
          </a>
        </footer>
      </main>
      {recording && token && (
        <VoiceDialog
          token={token}
          close={() => openVoice(false)}
          autoSearch={autoSearch}
          setAutoSearch={setAutoSearch}
          search={(value) => {
            openVoice(false);
            void send(value, true);
          }}
          draft={(value) => {
            openVoice(false);
            setText(value);
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
      <button className="cartBar" onClick={() => setModal('cart')} disabled={busy}>
        <ShoppingBag size={19} />
        View cart · {count} {count === 1 ? 'item' : 'items'}
        <b>₹{cart?.total ?? 0}</b>
      </button>
      {modal === 'cart' && (
        <Modal title="Your cart" drawer close={() => setModal(null)}>
          {cartView}
          <Settings profile={profile} edit={edit} disabled={busy} />
        </Modal>
      )}
      {modal === 'new' && (
        <Modal title="New chat" close={() => setModal(null)} locked={busy}>
          <h2>Start a new chat?</h2>
          <p className="sub">
            Your chat will be available in History for 24 hours after its last message. Pending approval will
            expire. Your cart and orders will stay.
          </p>
          <button className="primary" disabled={busy} onClick={newChat}>
            Start new chat
          </button>
        </Modal>
      )}
      {modal && modal !== 'new' && modal !== 'cart' && (
        <Account
          key={modal}
          mode={modal}
          token={token}
          profile={profile}
          change={setModal}
          close={() => setModal(null)}
          save={(t) => load(t, t !== token)}
          logout={logout}
          demo={enter}
        />
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
