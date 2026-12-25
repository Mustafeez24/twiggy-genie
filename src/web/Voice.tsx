import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2, LoaderCircle } from 'lucide-react';
import { auth, Modal } from './Account.js';
import { canSpeak, dictate, recognition, spokenReply } from './browser-speech.js';
import { adjustment } from '../agent/follow-ups.js';
import { automaticFoodSearch } from '../food-language.js';
import { startLive, type LiveMode } from './live-audio.js';
import './voice.css';
const languages = {
  'hi-IN': 'Hindi + English',
  'en-IN': 'English',
  'kn-IN': 'Kannada → English',
  'ta-IN': 'Tamil → English',
  'te-IN': 'Telugu → English',
};
const limitMessage = 'This server has used all its voice attempts. You can still type your order.';
const voiceError = (status: number, code?: string) => {
  switch (code) {
    case 'request_limit':
      return limitMessage;
    case 'disabled':
      return 'Voice is turned off on this server.';
    case 'gemini_access':
      return 'Gemini denied access to transcription. Check the server key and model permissions.';
    case 'gemini_model':
      return 'The configured Gemini transcription model is unavailable.';
    case 'gemini_input':
      return 'Gemini rejected the recording or transcription settings.';
    case 'gemini_timeout':
      return 'Gemini took too long to transcribe the recording.';
    case 'gemini_busy':
      return 'Gemini is busy right now.';
    case 'gemini_network':
      return 'Twiggy could not reach Gemini.';
    case 'gemini_response':
      return 'Gemini returned an unreadable transcript.';
    case 'gemini_unavailable':
      return 'Gemini transcription is unavailable right now.';
    case 'provider_access':
      return 'Sarvam denied access. Check the server API key and model access.';
    case 'credits_exhausted':
      return 'Sarvam reports insufficient credits. You can still type your order.';
    case 'provider_input':
      return 'Sarvam rejected the speech request. Check the audio format and language.';
    case 'provider_timeout':
      return 'Sarvam took too long to respond. You can still type your order.';
    case 'provider_network':
      return 'The server could not reach Sarvam. Check the server connection.';
    case 'provider_unavailable':
      return 'Sarvam is unavailable right now. Please type or try later.';
    case 'voice_unavailable':
    case 'provider_response':
      return 'The server could not read the speech response. Please type instead.';
    case 'invalid_reply':
      return 'This reply cannot be read aloud.';
  }
  if (status === 429) return 'Too many voice requests. Please type or try again in a minute.';
  if (status === 422) return 'I couldn’t hear that clearly. Please try again.';
  if (status === 413) return 'That recording was too large. Try a shorter request.';
  if (status === 401) return 'Your session expired. Sign in again.';
  if (status === 409) return 'That reply has changed. Refresh to see your latest chat.';
  if (status === 415 || status === 400) return 'The recording format could not be read. Try another browser.';
  return status
    ? 'The voice request failed (HTTP ' + status + '). Please type instead.'
    : 'Could not connect to Twiggy. Check that the server is running.';
};

// Display only known messages and numeric status codes. Never render raw provider responses.
async function failure(res: Response) {
  const payload = await res.json().catch(() => null);
  const http = payload?.providerStatus;
  return new Error(
    voiceError(res.status, payload?.error) +
      (Number.isInteger(http) && http >= 400 && http <= 599 ? ' (HTTP ' + http + ')' : ''),
  );
}
type Budget = { enabled: boolean; remaining?: number; limit?: number; reason?: string };
type Status = Budget & { gemini?: Budget; sarvam?: Budget };
async function checkVoice(signal: AbortSignal): Promise<Status> {
  const res = await fetch('/api/voice/status', {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!res.ok) throw await failure(res);
  const state = await res.json();
  if (typeof state?.enabled !== 'boolean') throw new Error('Unexpected voice status. Refresh Twiggy.');
  return state;
}
function explain(e: unknown) {
  if (e instanceof Error && e.name === 'TimeoutError')
    return 'The voice request timed out. Please type or try later.';
  return e instanceof Error && e.constructor === Error ? e.message : voiceError(0);
}

function useLiveBudget(mode: LiveMode) {
  const [available, setAvailable] = useState<{ limit: number; remaining: number }>();
  const [version, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/voice/live/status', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted) setAvailable(data[mode]);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mode, version]);
  return [available, () => refresh((n) => n + 1)] as const;
}

export function VoiceDialog({
  token,
  close,
  draft,
  autoSearch,
  setAutoSearch,
  search,
}: {
  token: string;
  close: () => void;
  draft: (text: string) => void;
  autoSearch: boolean;
  setAutoSearch: (enabled: boolean) => void;
  search: (text: string) => void;
}) {
  const [lang, language] = useState('hi-IN');
  const [phase, set] = useState<'ready' | 'permission' | 'recording' | 'waiting' | 'review'>('ready');
  const [error, report] = useState('');
  const [text, edit] = useState('');
  const [status, update] = useState<Status>();
  const browser = !!recognition();
  const [choice, choose] = useState<'browser' | 'gemini' | 'sarvam' | 'live'>();
  const [live, refreshLive] = useLiveBudget('captions');
  const [partial, caption] = useState('');
  const sarvam = status?.sarvam ?? status;
  const gemini = status?.gemini;
  const method =
    choice ??
    (browser
      ? 'browser'
      : gemini?.enabled
        ? 'gemini'
        : sarvam?.enabled
          ? 'sarvam'
          : live?.limit
            ? 'live'
            : gemini
              ? 'gemini'
              : 'sarvam');
  const budget: Budget | undefined =
    method === 'live' && live
      ? { ...live, enabled: live.remaining > 0, reason: live.remaining ? undefined : 'request_limit' }
      : method === 'gemini'
        ? gemini
        : method === 'sarvam'
          ? sarvam
          : undefined;
  const session = useRef<ReturnType<typeof dictate> | null>(null);
  const [seconds, tick] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const cancel = useRef(new AbortController());
  const timer = useRef(0);
  function release() {
    session.current?.cancel();
    session.current = null;
    window.clearInterval(timer.current);
    const r = recorder.current;
    if (r) {
      r.onstop = null;
      if (r.state === 'recording') r.stop();
      r.stream.getTracks().forEach((t) => t.stop());
    }
    recorder.current = null;
  }
  async function refresh() {
    const signal = cancel.current.signal;
    try {
      const state = await checkVoice(signal);
      if (!signal.aborted) update(state);
    } catch (e) {
      if (!signal.aborted) {
        update({ enabled: false });
        if (!browser) report((current) => current || explain(e));
      }
    }
  }
  useEffect(() => {
    cancel.current = new AbortController();
    void refresh();
    const dismiss = () => {
      if (document.hidden) close();
    };
    document.addEventListener('visibilitychange', dismiss);
    return () => {
      document.removeEventListener('visibilitychange', dismiss);
      cancel.current.abort();
      release();
    };
  }, []);
  const delivered = useRef(false);
  function received(value: string) {
    if (delivered.current || cancel.current.signal.aborted || document.hidden) return;
    delivered.current = true;
    if (autoSearch && automaticFoodSearch(value) && !adjustment(value)) {
      search(value.trim());
      return;
    }
    edit(value);
    set('review');
  }
  async function start() {
    delivered.current = false;
    report('');
    tick(0);
    if (method === 'live') {
      set('permission');
      caption('');
      session.current = startLive(
        token,
        { mode: 'captions' },
        {
          ready: () => set('recording'),
          partial: caption,
          waiting: () => set('waiting'),
          done: (value) => {
            refreshLive();
            received(value);
          },
          error: (message) => {
            refreshLive();
            report(message);
            set('ready');
          },
        },
      );
      return;
    }
    if (method === 'browser') {
      set('recording');
      try {
        session.current = dictate(received, (message) => {
          report(message);
          set('ready');
        });
      } catch {
        report('Could not start browser recognition. Try another available method or type your request.');
        set('ready');
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      report('Microphone unavailable. Use HTTPS or localhost, or type your request.');
      return;
    }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    if (!type) {
      report('Your browser cannot record supported audio. Please type instead.');
      return;
    }
    if (!budget?.enabled) return;
    const signal = cancel.current.signal;
    let stream: MediaStream | undefined;
    try {
      set('permission');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 });
      recorder.current = r;
      const parts: Blob[] = [];
      r.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      r.onerror = () => {
        release();
        report('Recording stopped. Please try again.');
        set('ready');
      };
      r.onstop = async () => {
        release();
        if (signal.aborted) return;
        set('waiting');
        const clip = new Blob(parts, { type });
        try {
          if (clip.size === 0 || clip.size > 1048576) throw new Error(voiceError(clip.size ? 413 : 422));
          const endpoint =
            method === 'gemini' ? '/api/voice/gemini/transcribe' : '/api/voice/transcribe?lang=' + lang;
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { ...auth(token), 'Content-Type': type },
            body: clip,
            signal: AbortSignal.any([signal, AbortSignal.timeout(24000)]),
          });
          if (!res.ok) throw await failure(res);
          const data = await res.json().catch(() => null);
          if (
            typeof data?.transcript !== 'string' ||
            !data.transcript.trim() ||
            data.transcript.length > 1200
          )
            throw new Error(voiceError(422));
          if (signal.aborted) return;
          received(data.transcript);
        } catch (e) {
          if (!signal.aborted) {
            const hint =
              method === 'gemini' && browser
                ? ' Choose Browser for a new recording without using a Gemini attempt.'
                : '';
            report(explain(e) + hint);
            set('ready');
          }
        } finally {
          if (!signal.aborted) {
            update(undefined);
            void refresh();
          }
        }
      };
      r.start();
      set('recording');
      const began = Date.now();
      timer.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - began) / 1000);
        tick(elapsed);
        if (elapsed >= 20 && r.state === 'recording') r.stop();
      }, 250);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      release();
      if (!signal.aborted) {
        set('ready');
        report('Could not open the microphone. Check your browser permission or type instead.');
      }
    }
  }
  return (
    <Modal title="Voice input" close={close}>
      <div className="voicePane accountForm">
        <div className={'voiceIcon ' + phase}>
          <Mic size={23} />
        </div>
        <h2>{phase === 'review' ? 'Review what Genie heard' : 'Talk to Genie'}</h2>
        {phase === 'ready' && (gemini || !!live?.limit || sarvam?.enabled || sarvam?.reason) && (
          <div className="speechMethods" role="group" aria-label="Recognition method">
            {browser && (
              <button
                type="button"
                aria-pressed={method === 'browser'}
                onClick={() => {
                  choose('browser');
                  report('');
                }}
              >
                Browser
              </button>
            )}
            {!!live?.limit && (
              <button
                type="button"
                aria-pressed={method === 'live'}
                onClick={() => {
                  choose('live');
                  report('');
                }}
              >
                Transcribe Live 1
              </button>
            )}
            {gemini && (
              <button
                type="button"
                aria-pressed={method === 'gemini'}
                onClick={() => {
                  choose('gemini');
                  report('');
                }}
              >
                Google Gemini
              </button>
            )}
            {(sarvam?.enabled || sarvam?.reason) && (
              <button
                type="button"
                aria-pressed={method === 'sarvam'}
                onClick={() => {
                  choose('sarvam');
                  report('');
                }}
              >
                Sarvam
              </button>
            )}
          </div>
        )}
        {phase === 'review' ? (
          <>
            <label>
              Your transcript
              <textarea autoFocus maxLength={1200} value={text} onChange={(e) => edit(e.target.value)} />
            </label>
            <p>Check the dish, budget and allergies. You’ll still need to send this message.</p>
            <button className="primary" disabled={!text.trim()} onClick={() => draft(text.trim())}>
              Use draft
            </button>
            {(browser || budget?.enabled) && (
              <button className="secondary" onClick={() => set('ready')}>
                Record again
              </button>
            )}
          </>
        ) : phase === 'ready' && method !== 'browser' && !budget?.enabled ? (
          <>
            {status ? (
              <p role="status">
                {budget?.reason
                  ? voiceError(503, budget.reason)
                  : 'Speech recognition is unavailable. Use a supported browser on HTTPS or localhost, or continue typing.'}
              </p>
            ) : (
              !error && <p role="status">Checking voice availability…</p>
            )}
            {(status || error) && (
              <button
                className="secondary"
                onClick={() => {
                  report('');
                  update(undefined);
                  void refresh();
                  refreshLive();
                }}
              >
                Check again
              </button>
            )}
            <button className="primary" onClick={close}>
              Back to typing
            </button>
          </>
        ) : (
          <>
            {method === 'browser' ? (
              <p>Speak in Indian English for up to 20 seconds. Your browser may process audio online.</p>
            ) : method === 'live' ? (
              <>
                <p>
                  Stream up to 20 seconds to Google as you speak. Closing stops the stream but can’t recall
                  audio already sent.
                </p>
                {(phase === 'recording' || phase === 'waiting') && (
                  <p className="liveCaption" aria-live="polite">
                    {partial || 'Listening for your request…'}
                  </p>
                )}
              </>
            ) : method === 'gemini' ? (
              <p>
                Record a new clip in English or Hinglish. Stopping or reaching 20 seconds sends the clip to
                Google Gemini for transcription. Close while recording to discard it.
              </p>
            ) : (
              <>
                <label>
                  Spoken language
                  <select
                    aria-label="Spoken language"
                    disabled={phase !== 'ready'}
                    value={lang}
                    onChange={(e) => language(e.target.value)}
                  >
                    {Object.entries(languages).map(([code, title]) => (
                      <option key={code} value={code}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  Record for up to 20 seconds. Stop to send the clip to Sarvam. Close this window before
                  stopping to discard it.
                </p>
              </>
            )}
            {phase === 'ready' && (
              <div className="voiceOptions">
                <label>
                  <input
                    type="checkbox"
                    checked={autoSearch}
                    onChange={(event) => setAutoSearch(event.target.checked)}
                  />
                  Send food searches automatically
                </label>
                <p>
                  {autoSearch
                    ? 'Cart changes and approvals still need your review.'
                    : 'Review every transcript before sending.'}
                </p>
              </div>
            )}
            {phase === 'ready' ? (
              <button className="primary" onClick={start}>
                <Mic size={18} />
                {method === 'browser'
                  ? 'Start listening'
                  : method === 'live'
                    ? 'Start live captions'
                    : method === 'gemini'
                      ? 'Record with Gemini'
                      : 'Start recording'}
              </button>
            ) : phase === 'recording' ? (
              <button
                className="primary"
                onClick={() => {
                  if (method === 'browser' || method === 'live') {
                    set('waiting');
                    session.current?.stop();
                    return;
                  }
                  const r = recorder.current;
                  if (r?.state === 'recording') r.stop();
                }}
              >
                <Square size={14} fill="currentColor" />
                {method === 'browser' || method === 'live'
                  ? 'Stop listening'
                  : 'Stop recording · ' + seconds + 's'}
              </button>
            ) : (
              <p role="status">
                {phase === 'permission'
                  ? method === 'live'
                    ? 'Connecting your microphone…'
                    : 'Waiting for microphone permission…'
                  : 'Transcribing…'}
              </p>
            )}
          </>
        )}
        {phase !== 'waiting' && budget?.limit != null && budget.remaining != null && (
          <small className="voiceBudget">
            {budget.remaining} of {budget.limit} server attempts left.{' '}
            {method === 'live'
              ? 'Each Live session uses one.'
              : method === 'gemini'
                ? 'Each Gemini clip uses one.'
                : 'Transcribing and listening each use one.'}{' '}
            Failed attempts count.
          </small>
        )}
        {error && !(budget?.reason === 'request_limit' && error === limitMessage) && (
          <p role="alert">{error}</p>
        )}
      </div>
    </Modal>
  );
}

type Reply = { token: string; reply: string };

export function Listen({ token, reply, sarvam }: Reply & { sarvam: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [live, refreshLive] = useLiveBudget('read');
  const [phase, setPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [notice, notify] = useState('');
  const reader = useRef<ReturnType<typeof startLive> | null>(null);
  const canRead = !!live?.limit && /(?:^|\n)1\. /.test(reply);
  function stopLive() {
    reader.current?.cancel();
    reader.current = null;
    setPhase('idle');
  }
  function playLive() {
    if (reader.current) {
      stopLive();
      refreshLive();
      return;
    }
    notify('');
    setPhase('loading');
    reader.current = startLive(
      token,
      { mode: 'read', reply },
      {
        ready: () => setPhase('playing'),
        done: () => {
          stopLive();
          refreshLive();
        },
        error: (message) => {
          stopLive();
          notify(message);
          refreshLive();
        },
      },
    );
  }
  const [failed, setFailed] = useState(false);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  function stop() {
    const current = utterance.current;
    if (!current) return;
    utterance.current = null;
    current.onend = current.onerror = null;
    window.speechSynthesis.cancel();
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        stop();
        stopLive();
        setPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      stop();
      reader.current?.cancel();
    };
  }, [reply, token]);
  function toggle() {
    if (playing) {
      stop();
      setPlaying(false);
      return;
    }
    try {
      const synth = window.speechSynthesis;
      const speech = new SpeechSynthesisUtterance(spokenReply(reply));
      speech.lang = 'en-IN';
      const voices = synth.getVoices?.() ?? [];
      const indian = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === 'en-in');
      const preferred = indian.find((v) => v.localService) ?? indian[0];
      if (preferred) speech.voice = preferred;
      speech.onend = () => {
        utterance.current = null;
        setPlaying(false);
      };
      speech.onerror = () => {
        utterance.current = null;
        setPlaying(false);
        setFailed(true);
      };
      utterance.current = speech;
      setPlaying(true);
      synth.speak(speech);
    } catch {
      stop();
      setPlaying(false);
      setFailed(true);
    }
  }
  if ((!canSpeak() || failed) && !canRead) {
    if (sarvam) return <SarvamListen token={token} reply={reply} />;
    return (
      <div className="listenRow" role="status">
        Audio unavailable. You can still read the reply above.
      </div>
    );
  }
  return (
    <div className="listenRow">
      {canSpeak() && !failed && (
        <button
          type="button"
          disabled={phase !== 'idle'}
          aria-pressed={playing}
          title="Read the latest reply in Indian English"
          onClick={toggle}
        >
          {playing ? <Square size={13} /> : <Volume2 size={16} />}
          {playing ? 'Stop audio' : 'Listen'}
        </button>
      )}
      {canRead && (
        <>
          <button
            type="button"
            disabled={playing || (!live?.remaining && phase === 'idle')}
            aria-pressed={phase !== 'idle'}
            onClick={playLive}
            title="Send up to three menu options to Google for audio"
          >
            {phase !== 'idle' ? <Square size={13} /> : <Volume2 size={16} />}
            {phase === 'idle' ? 'Gemini 4 Live' : phase === 'loading' ? 'Cancel Live' : 'Stop Live'}
          </button>
          <small>
            Live sends up to 3 options to Google · {live?.remaining} left. Check the cards for exact details.
          </small>
          {notice && <span role="status">{notice}</span>}
        </>
      )}
    </div>
  );
}

function SarvamListen({ token, reply }: Reply) {
  const [phase, set] = useState<'idle' | 'loading' | 'speaking'>('idle');
  const [error, report] = useState('');
  const ref = useRef<{ audio: HTMLAudioElement; controller: AbortController; url?: string } | null>(null);
  function stop() {
    const old = ref.current;
    ref.current = null;
    if (!old) return;
    old.controller.abort();
    old.audio.pause();
    if (old.url) URL.revokeObjectURL(old.url);
  }
  useEffect(() => () => stop(), [token, reply]);
  async function play() {
    if (ref.current) {
      stop();
      set('idle');
      return;
    }
    const audio = new Audio(),
      controller = new AbortController();
    const current = { audio, controller, url: '' };
    ref.current = current;
    report('');
    set('loading');
    try {
      const state = await checkVoice(controller.signal);
      const available = state.sarvam ?? state;
      if (!available.enabled) throw new Error(voiceError(503, available.reason ?? 'disabled'));
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { ...auth(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(23000)]),
      });
      if (!res.ok) throw await failure(res);
      const data = await res.blob();
      if (ref.current !== current) return;
      audio.src = current.url = URL.createObjectURL(data);
      audio.onended = () => {
        if (ref.current === current) {
          stop();
          set('idle');
        }
      };
      await audio.play();
      if (ref.current === current) set('speaking');
    } catch (e) {
      if (ref.current !== current) return;
      stop();
      set('idle');
      report(current.url ? 'Could not play audio. Please read the reply.' : explain(e));
    }
  }
  return (
    <div className="listenRow">
      <button type="button" title="Read the latest reply using Sarvam" onClick={play}>
        {phase === 'idle' ? (
          <Volume2 size={16} />
        ) : phase === 'loading' ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Square size={13} />
        )}
        {phase === 'idle' ? 'Listen' : phase === 'loading' ? 'Cancel audio' : 'Stop audio'}
      </button>
      {error && <span role="status">{error}</span>}
    </div>
  );
}
