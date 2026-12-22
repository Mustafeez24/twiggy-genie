import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock3, History, MessageSquare, ChevronRight } from 'lucide-react';
import { Modal, auth } from './Account.js';
import { Mark } from './Art.js';

export type ArchivedChat = { id: string; title: string; count: number; updated: string; expires: string };
type Line = { role: 'user' | 'assistant'; text: string };
const timestamp = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
function when(value: string, now: number) {
  const d = new Date(value);
  return (
    (d.toDateString() === new Date(now).toDateString() ? 'Today' : 'Yesterday') +
    ' · ' +
    timestamp.format(d)
  );
}

function Transcript({ token, item }: { token: string; item: ArchivedChat }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [status, setStatus] = useState('Opening chat…');
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      try {
        const r = await fetch('/api/chat/archives/' + encodeURIComponent(item.id), {
          headers: auth(token),
          cache: 'no-store',
          signal: stop.signal,
        });
        if (!r.ok) {
          setStatus(
            r.status === 404 ? 'This chat has expired.' : 'Could not open the chat. Try signing in again.',
          );
          return;
        }
        setLines((await r.json()).messages);
        setStatus('');
      } catch {
        if (!stop.signal.aborted) setStatus('Could not open this chat. Please try again.');
      }
    })();
    return () => stop.abort();
  }, [token, item.id]);
  return (
    <div className="pastChat">
      <h2>{item.title}</h2>
      <div className="pastMeta">{when(item.updated, Date.now())} · Read only</div>
      {status ? (
        <p role="status">{status}</p>
      ) : (
        <div className="pastLines" tabIndex={0} aria-label="Saved messages">
          {lines.map((line, i) =>
            line.role === 'user' ? (
              <p className="mine" key={i}>
                {line.text}
              </p>
            ) : (
              <div className="answer" key={i}>
                <span className="bot">
                  <Mark />
                </span>
                <p>{line.text}</p>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function ChatHistory({
  token,
  chats,
  busy,
}: {
  token: string;
  chats: ArchivedChat[];
  busy: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const [selected, setSelected] = useState('');
  const [mobile, setMobile] = useState(false);
  const available = chats.filter((c) => Date.parse(c.expires) > now);
  const current = available.find((c) => c.id === selected);
  useEffect(() => {
    const update = () => setNow(Date.now());
    if (now < Date.now() - 60000) update();
    const soonest = Math.min(...chats.map((c) => Date.parse(c.expires)).filter((end) => end > Date.now()));
    const alarm = setTimeout(update, Math.max(20, Math.min(60000, soonest - Date.now() + 10)));
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(alarm);
      document.removeEventListener('visibilitychange', update);
    };
  }, [chats, now]);
  const close = () => {
    setMobile(false);
    setSelected('');
  };
  const list = (
    <div className="pastList">
      <h2>
        <History size={19} />
        Chat history
      </h2>
      <p className="period">Last 24 hours</p>
      {available.length ? (
        <div className="pastItems">
          {available.map((c) => (
            <button key={c.id} disabled={busy} onClick={() => setSelected(c.id)} title={c.title}>
              <MessageSquare size={16} />
              <span>
                <b>{c.title}</b>
                <small>{when(c.updated, now)}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="pastEmpty">
          <Clock3 size={20} />
          Previous chats will appear here when you start a new one.
        </div>
      )}
    </div>
  );
  return (
    <>
      <section className="pastSidebar card" aria-label="Recent chats">
        {list}
      </section>
      <button type="button" className="historyToggle" onClick={() => setMobile(true)} disabled={busy}>
        <History size={16} />
        History{available.length > 0 && <span>{available.length}</span>}
      </button>
      {(mobile || current) && (
        <Modal title={current ? 'Saved chat' : 'Chat history'} close={close}>
          {current ? (
            <>
              <button className="textBtn backChats" onClick={() => setSelected('')}>
                <ArrowLeft size={15} />
                {mobile ? 'History' : 'Back to current chat'}
              </button>
              <Transcript key={current.id} item={current} token={token} />
            </>
          ) : (
            list
          )}
        </Modal>
      )}
    </>
  );
}
