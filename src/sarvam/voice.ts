import { geminiVoiceStatus } from '../gemini-voice.js';
import express, { type Express, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { allowance, checkAllowance, sarvam, SarvamError } from './client.js';
const modes = {
  'en-IN': 'transcribe',
  'hi-IN': 'translit',
  'kn-IN': 'translate',
  'ta-IN': 'translate',
  'te-IN': 'translate',
} as const;
const formats = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
} as const;
const transcript = z.object({ transcript: z.string().trim().min(1).max(1200) });
const speech = z.object({ audios: z.array(z.string().min(8).max(6000000)).length(1) });
function fail(res: Response, error: unknown) {
  const e = error instanceof SarvamError ? error : new SarvamError(502, 'voice_unavailable');
  return res.status(e.status).json({ error: e.code, providerStatus: e.providerStatus });
}
export function installVoice(app: Express, auth: RequestHandler) {
  app.get('/api/voice/status', (_req, res) => {
    const sarvam = allowance('voice');
    const gemini = geminiVoiceStatus();
    // Preserve the original single-provider status when Gemini is off.
    res
      .set('Cache-Control', 'no-store')
      .json('limit' in gemini ? { enabled: gemini.enabled || sarvam.enabled, gemini, sarvam } : sarvam);
  });
  const available: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      checkAllowance('voice');
    } catch (e) {
      fail(res, e);
      return;
    }
    next();
  };
  const raw = express.raw({ type: () => true, limit: '1mb', inflate: false });
  app.post(
    '/api/voice/transcribe',
    auth,
    available,
    (req, res, next) => {
      if (!Object.hasOwn(formats, req.get('content-type')?.split(';')[0].trim() ?? ''))
        return res.status(415).json({ error: 'audio_type' });
      raw(req, res, (error) => (error ? res.status(413).json({ error: 'audio_size' }) : next()));
    },
    async (req: any, res) => {
      const lang = req.query.lang;
      if (
        typeof lang !== 'string' ||
        !Object.hasOwn(modes, lang) ||
        !Buffer.isBuffer(req.body) ||
        !req.body.length
      )
        return res.status(400).json({ error: 'invalid_clip' });
      const type = req.get('content-type').split(';')[0].trim() as keyof typeof formats;
      const form = new FormData();
      form.set('file', new Blob([new Uint8Array(req.body)], { type }), 'voice.' + formats[type]);
      form.set('model', 'saaras:v4');
      form.set('mode', modes[lang as keyof typeof modes]);
      form.set('language_code', lang);
      try {
        const data = transcript.safeParse(await sarvam(req.userId, '/speech-to-text', form));
        if (!data.success) return res.status(422).json({ error: 'unclear' });
        res.json({ transcript: data.data.transcript });
      } catch (e) {
        fail(res, e);
      }
    },
  );
  // Speak only the authenticated user's latest, still-visible assistant message.
  // No raw address, token, confirmation ID, or caller-supplied speech prompt.
  app.post('/api/voice/speak', auth, available, async (req: any, res) => {
    const wanted = z.strictObject({ reply: z.string().min(1).max(1000) }).safeParse(req.body);
    if (!wanted.success) return res.status(400).json({ error: 'invalid_reply' });
    try {
      const row = (
        await query(
          "SELECT role,content FROM conversation_history WHERE user_id=$1 AND conversation_id='genie' ORDER BY id DESC LIMIT 1",
          [req.userId],
        )
      ).rows[0];
      if (row?.role !== 'assistant' || row.content.text !== wanted.data.reply)
        return res.status(409).json({ error: 'reply_changed' });
      const hindi = row.content.hinglish === true;
      const text = wanted.data.reply
        .replace(/TG-[0-9A-F]{8}/gi, '')
        .replace(/ · ••• [^\n]*/g, '')
        .replace(/₹(\d+)/g, hindi ? '$1 रुपये' : '$1 rupees')
        .replace(/ × /g, ' times ');
      const data = speech.parse(
        await sarvam(req.userId, '/text-to-speech', {
          model: 'bulbul:v3',
          speaker: 'shubh',
          language_code: hindi ? 'hi-IN' : 'en-IN',
          text,
          output_audio_codec: 'wav',
        }),
      );
      const wav = Buffer.from(data.audios[0], 'base64');
      if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw Error();
      res.type('audio/wav').send(wav);
    } catch (e) {
      fail(res, e);
    }
  });
}
