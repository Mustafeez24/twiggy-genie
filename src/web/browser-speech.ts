// Some browsers expose only the prefixed constructor. It isn't in all TS DOM libraries.
type Recognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type Constructor = new () => Recognizer;
export function recognition() {
  const browser = window as Window & {
    SpeechRecognition?: Constructor;
    webkitSpeechRecognition?: Constructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function dictate(done: (text: string) => void, fail: (message: string) => void) {
  const Speech = recognition();
  if (!Speech) throw Error();
  const listener = new Speech();
  listener.lang = 'en-IN';
  listener.continuous = false;
  listener.interimResults = false;
  listener.maxAlternatives = 1;
  let active = true;
  let timer = 0;
  const unclear = 'No clear speech detected. Please try again or type your request.';
  function cancel() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    listener.onresult = listener.onerror = listener.onend = null;
    try {
      listener.abort();
    } catch {
      /* Already stopped by the browser. */
    }
  }
  function error(message: string) {
    if (!active) return;
    cancel();
    fail(message);
  }
  function stop() {
    if (!active) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => error(unclear), 5000);
    try {
      listener.stop();
    } catch {
      error(unclear);
    }
  }
  listener.onresult = ({ results }) => {
    if (!active) return;
    const segments = Array.from(results);
    // Do not send an unfinished phrase that could be missing a restriction.
    if (segments.some((segment) => !segment.isFinal)) return;
    const text = segments
      .map((x) => x[0]?.transcript)
      .join(' ')
      .trim();
    if (!text) return;
    if (text.length > 1200) return error('That message is too long. Try a shorter request.');
    cancel();
    done(text);
  };
  listener.onerror = ({ error: code }) => {
    if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture')
      error('Check microphone access in your browser or type your request.');
    else if (code === 'no-speech') error(unclear);
    else error('Browser recognition failed. Try another available method or type your request.');
  };
  listener.onend = () => error(unclear);
  timer = window.setTimeout(stop, 20000);
  try {
    listener.start();
  } catch {
    cancel();
    throw Error();
  }
  return { cancel, stop };
}

export function canSpeak() {
  return (
    typeof window.SpeechSynthesisUtterance === 'function' &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.speechSynthesis.cancel === 'function'
  );
}

export function spokenReply(reply: string) {
  return reply
    .replace(/TG-[0-9A-F]{8}/gi, '')
    .replace(/ · ••• [^\n]*/g, '')
    .replace(/₹(\d+)/g, '$1 rupees')
    .replace(/ × /g, ' times ')
    .trim();
}
