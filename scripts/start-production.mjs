// Default-deny deployment entry point. Keep offline and optional Google chat
// and audio settings independent. Never switch providers on a failed request.
import 'dotenv/config';

Object.assign(process.env, {
  NODE_ENV: 'production',
  SARVAM_API_KEY: '',
  SARVAM_VOICE_ENABLED: 'false',
  SARVAM_FALLBACK_ENABLED: 'false',
  SARVAM_MAX_REQUESTS: '0',
});

const { modelAvailable } = await import('../dist/src/agent/provider-budget.js');
const { geminiVoiceStatus } = await import('../dist/src/gemini-voice.js');
const { liveStatus } = await import('../dist/src/live-voice.js');
console.log('[twiggy] provider opt-ins', {
  liveCaptions: liveStatus().captions.remaining > 0,
  liveReadout: liveStatus().read.remaining > 0,
  chat: modelAvailable(),
  transcription: geminiVoiceStatus().enabled,
});
await import('../dist/src/server-pg.js');
