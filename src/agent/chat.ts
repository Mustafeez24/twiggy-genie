import { automaticFoodSearch } from '../food-language.js';
import { favorites } from './suggestions.js';
import { command } from './hinglish.js';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { CommerceError } from '../commerce-pg.js';
import type { Response } from 'express';
import { z } from 'zod';
import { profile } from '../commerce-pg.js';
import { query, transaction } from '../db.js';
import { publicReview, runTurn, yes, type Memory } from './order.js';
import { archives } from './archive.js';
import { configuredModel, type ProviderUsage } from './planner.js';
import { modelAvailable } from './provider-budget.js';
import { Tools } from './tools.js';

const bodySchema = z.strictObject({
  message: z.string().trim().min(1).max(1200),
  review: z.string().uuid().optional(),
  voiceSearch: z.literal(true).optional(),
});
const recent = `SELECT role,content,id,created_at > now()-interval '65 seconds' AS active
  FROM conversation_history WHERE user_id=$1 AND conversation_id='genie' ORDER BY id DESC LIMIT 20`;
const record = `INSERT INTO conversation_history(user_id,conversation_id,role,content)
  VALUES ($1,'genie',$2,$3) RETURNING id`;

function redact(s: string) {
  return s
    .replace(
      /\b(?:gemini_api_key|google_api_key|sarvam_api_key|jwt_secret|password|api[_ -]?key)\s*[:=]\s*\S+/gi,
      '[private]',
    )
    .replace(/(?:https?:\/\/|postgres(?:ql)?:\/\/|Bearer\s+|AIza|npg_)\S+/gi, '[private]')
    .replace(/\b[\w.-]+@[\w.-]+\b|\b\d{9,}\b/g, '[private]');
}

export async function history(req: any, res: Response) {
  const { rows } = await query(recent, [req.userId]);
  const last = rows[0]?.role === 'assistant' ? rows[0].content : {};
  const orderId =
    rows.find((r) => r.role === 'assistant' && r.content.order)?.content.order ??
    (
      await query(
        "SELECT id FROM orders WHERE user_id=$1 AND status NOT IN ('DELIVERED','CANCELLED') AND created_at > now() - interval '180 seconds' ORDER BY created_at DESC LIMIT 1",
        [req.userId],
      )
    ).rows[0]?.id;
  res.set('Cache-Control', 'no-store').json({
    archives: await archives(req.userId),
    order_id: orderId,
    messages: rows.reverse().map((r) => ({ role: r.role, text: r.content.text })),
    choices: last.choices,
    review: publicReview(last, req.sessionId),
  });
}

// A short row lock serializes admission. Never hold a DB connection while waiting for the LLM.
async function begin(userId: string, message: string) {
  return transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const { rows } = await tx.query(recent, [userId]);
    const first = rows[0];
    if (first?.role === 'user' && first.active) return null;
    const last: Memory = first?.role === 'assistant' ? first.content : { text: '' };
    if (last.pending && !yes.test(command(message))) {
      await tx.query('UPDATE order_confirmations SET used=true WHERE id=$1 AND user_id=$2', [
        last.pending.id,
        userId,
      ]);
    }
    await tx.query(record, [userId, 'user', { text: redact(message) }]);
    const previous = rows
      .filter((r) => r.role === 'user')
      .slice(0, 3)
      .reverse()
      .map((r) => r.content.text.slice(0, 200));
    return { last, previous };
  });
}

export async function chat(req: any, res: Response) {
  const wanted = req.get('X-Twiggy-Require-Model');
  const offline = !modelAvailable() || req.get('X-Twiggy-No-Model') === '1';
  if (wanted && offline) return res.status(409).json({ error: 'provider_disabled' });
  if (wanted && wanted !== configuredModel()) return res.status(409).json({ error: 'model_mismatch' });
  const providers: ProviderUsage[] = [];
  const body = bodySchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: 'Send a short message.' });
  const voiceSearch = !!body.data.voiceSearch;
  // Refuse approvals before begin() can invalidate a pending checkout.
  if (voiceSearch && wanted) return res.status(409).json({ error: 'provider_disabled' });
  if (voiceSearch && (body.data.review || !automaticFoodSearch(body.data.message)))
    return res.status(400).json({ message: 'Please review and send this action manually.' });
  const userId = req.userId;
  const p = await profile(userId);
  const message = body.data.message;
  const safeMessage = redact(message.replaceAll(p.address, '[address]'));
  const context = await begin(userId, safeMessage);
  if (!context) return res.status(409).json({ message: 'Another turn is in progress. Please wait.' });
  const stream = req.headers.accept === 'application/x-ndjson';
  if (stream) {
    res.set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
  }
  const emit = (o: object) => {
    if (stream && !res.destroyed) res.write(JSON.stringify(o) + '\n');
  };
  const signal = AbortSignal.timeout(55000);
  const tools = new Tools(emit, signal, voiceSearch);
  let outcome;
  try {
    // Use only the local listener. Never forward credentials to a Host header or request URL.
    const endpoint = new URL('http://127.0.0.1:' + req.socket.localPort + '/mcp');
    await tools.open(endpoint, req.headers.authorization);
    outcome = await runTurn({
      ...context,
      favorites: () => favorites(userId),
      noModel: offline || voiceSearch,
      backupUser: !wanted && req.get('X-Twiggy-Allow-Backup') === '1' ? userId : undefined,
      observe: (usage) => {
        if (providers.at(-1)?.model === usage.model) providers[providers.length - 1] = usage;
        else providers.push(usage);
      },
      message: safeMessage,
      review: body.data.review,
      user: { city: p.city, diet: p.diet, allergens: p.allergens, budget: p.budget, session: req.sessionId },
      tools,
      emit,
    });
  } catch {
    const uncertain = tools.events.some((e) => e.tool === 'place_order');
    outcome = {
      memory: {
        text: uncertain
          ? 'I couldn’t verify placement. Check your orders before retrying.'
          : 'I lost contact with the food service. Refresh your cart before trying again.',
      } as Memory,
      tokens: 0,
      error: 'service_unavailable',
      cart: null,
    };
  } finally {
    await tools.client.close().catch(() => {});
  }
  const { memory, cart, tokens, error } = outcome;
  await query(record, [userId, 'assistant', memory]);
  const result = {
    order_id: memory.order,
    choices: memory.choices,
    alternative: memory.switchOffer
      ? 'Switch restaurant'
      : (memory.correction?.prompt ?? memory.related?.prompt),
    reply: memory.text,
    review: publicReview(memory, req.sessionId),
    cart,
    events: tools.events,
    usage:
      providers.length > 1
        ? {
            calls: providers.length,
            model: providers.at(-1)?.model,
            input_tokens: null,
            output_tokens: null,
            total_tokens: null,
            attempts: providers,
          }
        : providers.length
          ? { ...providers[0], calls: 1 }
          : { total_tokens: tokens, calls: 0, input_tokens: 0, output_tokens: 0, model: null },
    error,
  };
  if (!stream) return res.json(result);
  for (const part of memory.text.match(/[^\n]+\n?|\n/g) ?? []) emit({ type: 'text', text: part });
  emit({ type: 'done', ...result });
  res.end();
}

// The caller holds the user's row lock, the same lock used for turn admission.
export async function invalidateReview(tx: PoolClient, userId: string, archive: boolean) {
  const { rows } = await tx.query(recent, [userId]);
  const latest = rows[0];
  if (latest?.role === 'user' && latest.active)
    throw new CommerceError('busy', 'Wait for the current message to finish.', 409);
  if (archive) {
    if (latest?.content?.pending?.id)
      await tx.query('UPDATE order_confirmations SET used=true WHERE user_id=$1 AND id=$2', [
        userId,
        latest.content.pending.id,
      ]);
    await tx.query(
      "UPDATE conversation_history SET conversation_id=$2 WHERE user_id=$1 AND conversation_id='genie'",
      [userId, randomUUID()],
    );
  } else {
    await tx.query('UPDATE order_confirmations SET used=true WHERE user_id=$1 AND used=false', [userId]);
    if (latest)
      await tx.query(record, [
        userId,
        'assistant',
        {
          text: 'Preferences saved. Review your cart again before ordering.',
          order: latest.content.order,
          limits: latest.content.limits,
        },
      ]);
  }
}

export async function resetChat(userId: string) {
  await transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    await invalidateReview(tx, userId, true);
  });
  return { ok: true };
}
