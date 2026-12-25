import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Express, RequestHandler } from 'express';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { query } from './db.js';
import { bursts, publicOrigin } from './http-policy.js';
import { menuWords } from './agent/spelling.js';
import type { Memory } from './agent/order.js';

// One push-to-talk turn OR one readout. The browser never receives a provider
// credential and cannot choose a model, upstream URL, system instruction or tool.
type Mode = 'captions' | 'read';
const intent = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('captions') }),
  z.strictObject({ mode: z.literal('read'), reply: z.string().min(1).max(2000) }),
]);
type Ticket = z.infer<typeof intent> & { owner: string; session: string; expires: number };
const key = () => process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
const used = { captions: 0, read: 0 };
function budget(mode: Mode) {
  const env = process.env;
  const raw = mode === 'captions' ? env.GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS : env.GEMINI_4_LIVE_MAX_SESSIONS;
  const enabled = env.TWIGGY_NO_MODEL !== '1' && env.TWIGGY_ENABLE_LIVE === 'true' && key();
  const limit = enabled && /^(?:[1-9]\d?|100)$/.test(raw ?? '') ? Number(raw) : 0;
  return { limit, remaining: Math.max(0, limit - used[mode]) };
}
export const liveStatus = () => ({ captions: budget('captions'), read: budget('read') });

function allowedOrigin(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (publicOrigin) return origin === new URL(publicOrigin).origin;
  return (
    /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) &&
    origin === 'http://' + req.headers.host
  );
}

const vocabulary = new Set<string>(menuWords);
function readout(last: Memory, expected: string) {
  if (
    !last ||
    last.text !== expected ||
    last.pending ||
    last.switchOffer ||
    !/(?:^|\n)1\. /.test(expected) ||
    !last.choices?.length
  )
    return;
  // Only catalogue words, counts and numbers. No prompts, chat text, merchant
  // descriptions, addresses, confirmation IDs or profile details go to Live.
  const lines = [];
  for (const [i, d] of last.choices.slice(0, 3).entries()) {
    const portions = d.servings ?? 1;
    if (
      !/^[A-Za-z ()-]{1,80}$/.test(d.name) ||
      !d.name
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean)
        .every((word) => vocabulary.has(word)) ||
      ![portions, d.price, d.eta_minutes].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 100000)
    )
      return;
    lines.push(
      'Option ' +
        (i + 1) +
        '. ' +
        (portions === 1 ? '' : portions + ' portions of ') +
        d.name +
        ', ' +
        d.price * portions +
        ' rupees, estimated ' +
        d.eta_minutes +
        ' minutes.',
    );
  }
  return lines.join(' ');
}

function googleSocket(secret: string) {
  const endpoint =
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
  return new WebSocket(endpoint + '?key=' + encodeURIComponent(secret), {
    handshakeTimeout: 9000,
    maxPayload: 1024 * 1024,
    perMessageDeflate: false,
  });
}

function setup(mode: Mode) {
  return mode === 'captions'
    ? {
        model: 'models/gemini-transcribe-live-1',
        generationConfig: { responseModalities: ['TEXT'] },
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        inputAudioTranscription: {
          languageCodes: [],
          mode: 'VERBATIM',
          customVocabulary: [
            'Masala Dosa',
            'Mysore Masala Dosa',
            'Hakka Noodles',
            'Pav Bhaji',
            'Chilli Paneer',
            'Biryani',
            'Jain',
            'peanuts',
          ],
        },
      }
    : {
        model: 'models/gemini-4-live',
        generationConfig: { responseModalities: ['AUDIO'] },
        systemInstruction: {
          parts: [
            {
              text: 'Read the supplied menu options aloud exactly once in Indian English. Preserve every number. Do not add commentary, recommendations, safety claims or orders.',
            },
          ],
        },
      };
}

export function installLiveVoice(app: Express, auth: RequestHandler) {
  const tickets = new Map<string, Ticket>();
  const active = new Set<string>();
  app.get('/api/voice/live/status', (_req, res) => res.json(liveStatus()));
  app.post('/api/voice/live/ticket', bursts(12), auth, (req: any, res) => {
    if (!allowedOrigin(req)) return res.sendStatus(403);
    const request = intent.safeParse(req.body);
    if (!request.success) return res.sendStatus(400);
    const state = budget(request.data.mode);
    if (!state.limit) return res.sendStatus(503);
    if (!state.remaining || tickets.size >= 100 || active.has(req.userId)) return res.sendStatus(429);
    const ticket = randomUUID();
    tickets.set(ticket, {
      ...request.data,
      owner: req.userId,
      session: req.sessionId,
      expires: Date.now() + 15000,
    });
    setTimeout(() => tickets.delete(ticket), 15000).unref();
    res.json({ ticket });
  });

  return function attach(server: Server, connect = googleSocket) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
    server.on('upgrade', (req, socket, head) => {
      if (req.url !== '/api/voice/live' || !allowedOrigin(req) || wss.clients.size >= 24 || !tickets.size) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (client) => bridge(client));
    });

    function bridge(client: WebSocket) {
      let provider: WebSocket | undefined;
      let owner: string | undefined;
      let state: 'ticket' | 'connecting' | 'audio' | 'waiting' | 'closed' = 'ticket';
      let sent = 0,
        played = 0,
        final = '';
      let timer = setTimeout(() => finish('timeout'), 5000);
      function timeout(ms: number) {
        clearTimeout(timer);
        timer = setTimeout(() => finish('timeout'), ms);
      }
      function event(data: object) {
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(data));
      }
      function finish(error?: string) {
        if (state === 'closed') return;
        state = 'closed';
        clearTimeout(timer);
        if (owner) active.delete(owner);
        if (provider) provider.close();
        if (error) event({ error });
        client.close();
      }
      client.on('error', () => finish());
      client.on('close', () => finish());
      client.on('message', (data, binary) => {
        if (state === 'ticket' && !binary) {
          const id = data.toString();
          const request = tickets.get(id);
          tickets.delete(id);
          if (!request || request.expires <= Date.now() || active.has(request.owner))
            return finish('expired');
          owner = request.owner;
          active.add(owner);
          state = 'connecting';
          timeout(18000);
          void begin(request).catch(() => finish('unavailable'));
          return;
        }
        if (state !== 'audio' || !provider || provider.readyState !== WebSocket.OPEN)
          return finish('invalid');
        if (!binary && data.toString() === 'stop') {
          if (!sent) return finish('unclear');
          state = 'waiting';
          timeout(12000);
          provider.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
          return;
        }
        if (
          !binary ||
          !Buffer.isBuffer(data) ||
          !data.length ||
          data.length % 2 ||
          (sent += data.length) > 20 * 16000 * 2 ||
          provider.bufferedAmount > 128000
        )
          return finish('invalid');
        provider.send(
          JSON.stringify({
            realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: data.toString('base64') } },
          }),
        );
      });

      async function begin(request: Ticket) {
        const { mode, session, owner: user } = request;
        const current = await query(
          'SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at>now()',
          [session, user],
        );
        if (!current.rowCount) return finish('expired');
        let text: string | undefined;
        if (request.mode === 'read') {
          const last = (
            await query(
              "SELECT role,content FROM conversation_history WHERE user_id=$1 AND conversation_id='genie' ORDER BY id DESC LIMIT 1",
              [user],
            )
          ).rows[0];
          if (last?.role === 'assistant') text = readout(last.content, request.reply);
          if (!text) return finish('stale');
        }
        if (state !== 'connecting' || client.readyState !== WebSocket.OPEN) return;
        const secret = key();
        if (!secret || !budget(mode).remaining) return finish('limit');
        // Reserve synchronously across concurrent users. Never retry automatically.
        used[mode]++;
        const upstream = (provider = connect(secret));
        upstream.on('unexpected-response', (_req, res) => {
          res.destroy();
          finish(
            res.statusCode === 429
              ? 'quota'
              : res.statusCode === 403 || res.statusCode === 401
                ? 'access'
                : 'unavailable',
          );
        });
        upstream.on('error', () => finish('unavailable'));
        upstream.on('close', (code) =>
          finish(code === 1008 ? 'access' : code === 1013 ? 'quota' : 'unavailable'),
        );
        upstream.on('open', () => upstream.send(JSON.stringify({ setup: setup(mode) })));
        upstream.on('message', (data) => {
          if (state === 'closed') return;
          try {
            const msg: LiveServerMessage & { error?: unknown } = JSON.parse(data.toString());
            if (msg.error) {
              const code = (msg.error as { code?: unknown }).code;
              return finish(code === 429 ? 'quota' : code === 401 || code === 403 ? 'access' : 'unavailable');
            }
            if (msg.toolCall || msg.goAway) return finish('unavailable');
            if (msg.setupComplete) {
              if (state !== 'connecting') return finish('invalid');
              timeout(mode === 'captions' ? 25000 : 40000);
              state = mode === 'captions' ? 'audio' : 'waiting';
              upstream.send(
                JSON.stringify({ realtimeInput: mode === 'captions' ? { activityStart: {} } : { text } }),
              );
              event({ ready: true });
            }
            const sc = msg.serverContent;
            if (!sc) return;
            if (sc.interrupted || state === 'connecting') return finish('unavailable');
            if (mode === 'captions') {
              const segment = sc.inputTranscription?.text ?? '';
              const partial = sc.interimInputTranscription?.text ?? '';
              if (typeof segment !== 'string' || typeof partial !== 'string') return finish('unclear');
              final = (final + ' ' + segment.trim()).trim();
              if (final.length > 1200 || partial.length > 1200) return finish('unclear');
              if (partial || segment) event({ partial: (final + ' ' + partial).trim() });
            } else {
              for (const part of sc.modelTurn?.parts ?? []) {
                const audio = part.inlineData;
                if (!audio || part.thought) continue;
                if (!/^audio\/pcm(?:;\s*rate=24000)?$/i.test(audio.mimeType ?? '') || !audio.data)
                  return finish('unavailable');
                const pcm = Buffer.from(audio.data, 'base64');
                if (
                  !pcm.length ||
                  pcm.length % 2 ||
                  (played += pcm.length) > 30 * 24000 * 2 ||
                  client.bufferedAmount > 512000
                )
                  return finish('unavailable');
                if (client.readyState === WebSocket.OPEN) client.send(pcm);
              }
            }
            if (sc.turnComplete || (mode === 'captions' && sc.generationComplete)) {
              if (state !== 'waiting' || (mode === 'captions' ? !final : !played)) return finish('unclear');
              event(mode === 'captions' ? { transcript: final } : { done: true });
              finish();
            }
          } catch {
            finish('unavailable');
          }
        });
      }
    }
  };
}
