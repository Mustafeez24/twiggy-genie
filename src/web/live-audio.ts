import { auth } from './Account.js';

export type LiveMode = 'captions' | 'read';
type Options = { mode: 'captions' } | { mode: 'read'; reply: string };
type Callbacks = {
  error: (message: string) => void;
  ready: () => void;
  partial?: (text: string) => void;
  waiting?: () => void;
  done: (text: string) => void;
};

const unavailable = 'Live audio stopped. Try Browser or continue with text.';
const limited = 'Live session limit reached. You can still use the browser controls.';
const messages: Record<string, string> = {
  expired: 'Session expired. Sign in again.',
  stale: 'These choices are unavailable for readout. Check your latest results.',
  unclear: 'No final transcript. Try Browser or type your request.',
  limit: limited,
  quota: 'Google Live is busy or out of quota. Use the browser controls or type.',
  access: 'Google rejected this Live session. Check server access or use Browser.',
  timeout: 'Live audio timed out. Try Browser or continue with text.',
};

// One explicit click per connection. Closing the dialog never submits a partial
// caption, falls through to another provider, or replays a recording.
export function startLive(token: string, options: Options, callbacks: Callbacks) {
  const controller = new AbortController();
  let socket: WebSocket | undefined;
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let worklet: AudioWorkletNode | undefined;
  let next = 0,
    complete = false;
  let last: AudioBufferSourceNode | undefined;
  const timeout = window.setTimeout(() => fail(messages.timeout), 55000);
  function releaseAudio() {
    if (worklet) {
      worklet.port.onmessage = null;
      worklet.disconnect();
      worklet = undefined;
    }
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    if (context) void context.close().catch(() => {});
    context = undefined;
  }
  function cancel() {
    if (controller.signal.aborted) return;
    controller.abort();
    clearTimeout(timeout);
    releaseAudio();
    socket?.close();
  }
  function fail(message = unavailable) {
    if (controller.signal.aborted) return;
    cancel();
    callbacks.error(message);
  }
  function done(text = '') {
    if (controller.signal.aborted) return;
    cancel();
    callbacks.done(text);
  }
  function enqueue(chunk: ArrayBuffer) {
    if (!context || options.mode !== 'read' || !chunk.byteLength || chunk.byteLength % 2) return fail();
    const raw = new DataView(chunk);
    const audio = context.createBuffer(1, chunk.byteLength / 2, 24000);
    const samples = audio.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = raw.getInt16(2 * i, true) / 32768;
    const node = context.createBufferSource();
    node.buffer = audio;
    node.connect(context.destination);
    next = Math.max(next, context.currentTime + 0.025);
    last = node;
    node.onended = () => {
      if (node !== last) return;
      last = undefined;
      if (complete) done();
    };
    node.start(next);
    next += audio.duration;
  }
  function onReady() {
    if (options.mode === 'captions') {
      if (!stream || !context || !worklet) return fail();
      worklet.port.onmessage = ({ data }) => {
        if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 128000) return fail();
        socket.send(data);
        if (data === 'stop') {
          releaseAudio();
          callbacks.waiting?.();
        }
      };
      context.createMediaStreamSource(stream).connect(worklet);
      worklet.connect(context.destination);
    }
    callbacks.ready();
  }
  async function open() {
    if (!window.isSecureContext || !window.AudioContext)
      return fail('Live audio needs HTTPS or localhost and Web Audio.');
    const record = options.mode === 'captions';
    context = new AudioContext(record ? { sampleRate: 16000 } : {});
    await context.resume();
    if (controller.signal.aborted) return;
    if (record) {
      if (context.sampleRate !== 16000 || !context.audioWorklet || !navigator.mediaDevices?.getUserMedia)
        return fail('This browser cannot stream microphone audio. Try Browser or type instead.');
      await context.audioWorklet.addModule('/live-pcm.js');
      if (controller.signal.aborted) return;
      worklet = new AudioWorkletNode(context, 'twiggy-pcm', {
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true },
      });
      if (controller.signal.aborted) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = mic;
      mic.getAudioTracks()[0].onended = () => fail();
    }
    const res = await fetch('/api/voice/live/ticket', {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
      signal: controller.signal,
      redirect: 'error',
    });
    if (!res.ok)
      return fail(res.status === 429 ? limited : res.status === 401 ? messages.expired : unavailable);
    const data = await res.json();
    if (controller.signal.aborted || typeof data.ticket !== 'string') return fail();
    const ws = (socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/voice/live',
    ));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(data.ticket);
    ws.onerror = ws.onclose = () => {
      if (!complete) fail();
    };
    ws.onmessage = ({ data }) => {
      if (controller.signal.aborted || complete) return;
      try {
        if (data instanceof ArrayBuffer) return enqueue(data);
        const msg = JSON.parse(data);
        if (msg.error) return fail(messages[msg.error] || unavailable);
        if (msg.ready) return onReady();
        if (record && typeof msg.partial === 'string') callbacks.partial?.(msg.partial);
        if (
          record &&
          typeof msg.transcript === 'string' &&
          msg.transcript.trim() &&
          msg.transcript.length <= 1200
        )
          done(msg.transcript);
        if (!record && msg.done) {
          complete = true;
          if (!last) done();
        }
      } catch {
        fail();
      }
    };
  }
  void open().catch((e) =>
    fail(e?.name === 'NotAllowedError' ? 'Check microphone or playback permissions.' : unavailable),
  );
  return { cancel, stop: () => worklet?.port.postMessage('stop') };
}
