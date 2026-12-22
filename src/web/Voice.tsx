import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2, LoaderCircle } from 'lucide-react';
import { auth, Modal } from './Account.js';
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
  if (status === 415 || status === 400)
    return 'The recording format could not be read. Try another browser.';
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
async function checkVoice(signal: AbortSignal): Promise<Budget> {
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

export function VoiceDialog({
  token,
  close,
  draft,
}: {
  token: string;
  close: () => void;
  draft: (text: string) => void;
}) {
  const [lang, language] = useState('hi-IN');
  const [phase, set] = useState<'ready' | 'permission' | 'recording' | 'waiting' | 'review'>('ready');
  const [error, report] = useState('');
  const [text, edit] = useState('');
  const [budget, update] = useState<Budget>();
  const [seconds, tick] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const cancel = useRef(new AbortController());
  const timer = useRef(0);
  function release() {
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
      if (!signal.aborted) report((current) => current || explain(e));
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
  async function start() {
    report('');
    tick(0);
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
          const res = await fetch('/api/voice/transcribe?lang=' + lang, {
            method: 'POST',
            headers: { ...auth(token), 'Content-Type': type },
            body: clip,
            signal: AbortSignal.any([signal, AbortSignal.timeout(24000)]),
          });
          if (!res.ok) throw await failure(res);
          const data = await res.json();
          if (typeof data?.transcript !== 'string' || !data.transcript.trim())
            throw new Error(voiceError(422));
          if (signal.aborted) return;
          edit(data.transcript);
          set('review');
        } catch (e) {
          if (!signal.aborted) {
            report(explain(e));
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
            {budget?.enabled && (
              <button className="secondary" onClick={() => set('ready')}>
                Record again
              </button>
            )}
          </>
        ) : phase === 'ready' && !budget?.enabled ? (
          <>
            {budget ? (
              <p role="status">{voiceError(503, budget.reason ?? 'disabled')}</p>
            ) : (
              !error && <p role="status">Checking voice availability…</p>
            )}
            {(budget || error) && (
              <button
                className="secondary"
                onClick={() => {
                  report('');
                  update(undefined);
                  void refresh();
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
            {phase === 'ready' ? (
              <button className="primary" onClick={start}>
                <Mic size={18} />
                Start recording
              </button>
            ) : phase === 'recording' ? (
              <button
                className="primary"
                onClick={() => {
                  const r = recorder.current;
                  if (r?.state === 'recording') r.stop();
                }}
              >
                <Square size={14} fill="currentColor" />
                Stop recording · {seconds}s
              </button>
            ) : (
              <p role="status">
                {phase === 'permission' ? 'Waiting for microphone permission…' : 'Transcribing…'}
              </p>
            )}
          </>
        )}
        {budget?.limit != null && budget.remaining != null && (
          <small className="voiceBudget">
            {budget.remaining} of {budget.limit} server attempts left. Transcribing and listening each use
            one. Failed attempts count.
          </small>
        )}
        {error && !(budget?.reason === 'request_limit' && error === limitMessage) && (
          <p role="alert">{error}</p>
        )}
      </div>
    </Modal>
  );
}

export function Listen({ token, reply }: { token: string; reply: string }) {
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
      const available = await checkVoice(controller.signal);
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
