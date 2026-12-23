import {
  makeScorer,
  sameBasket,
  type Attempt,
  type Basket,
  type Input,
  type Item,
  type Turn,
} from './scorer.js';

type Options = { base: string; noModel: boolean; model?: string };
type Scorer = ReturnType<typeof makeScorer>;
const scrub = (s: string) =>
  s
    .replace(
      /(?:Bearer\s+|https?:\/\/|postgres(?:ql)?:\/\/|AIza|npg_)\S+|[\w.-]+@[\w.-]+|[\da-f]{8}-[\da-f-]{27,}|TG-[A-F0-9]{8}|\b\d{9,}\b/gi,
      '[private]',
    )
    .slice(0, 1800);
const pickLine = (l: any): Item => ({
  dish_id: l.dish_id,
  quantity: l.quantity,
  line_total: l.line_total,
  price: l.price,
  name: l.name,
});
const pickBasket = (b: any): Basket => ({
  restaurant_id: b.restaurant_id,
  lines: b.lines.map(pickLine),
  total: b.total,
  eta_minutes: b.eta_minutes,
});
class Failure extends Error {}

// Only profile and user text reach the app. The scorer has no way to change search results.
export async function journey(input: Input, opts: Options, scorer: Scorer): Promise<Attempt> {
  const result: Attempt = { id: input.id, turns: [], elapsedMs: 0 };
  let bearer = '',
    pending = '',
    profileAddress = '';
  const t0 = performance.now();
  const request = async (path: string, body?: object, extra: Record<string, string> = {}) => {
    const response = await fetch(opts.base + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(path === '/api/chat' ? 65000 : 15000),
      headers: {
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...extra,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Failure(path + ' HTTP ' + response.status);
    return response;
  };
  const get = async (path: string) => (await request(path)).json() as Promise<any>;
  const state = async () =>
    Promise.all([get('/api/cart'), get('/api/orders'), get('/api/chat/history'), get('/api/profile')]);
  const profileOK = (profile: any) =>
    profile.city === input.profile.city &&
    profile.diet === input.profile.diet &&
    profile.budget === (input.profile.budget ?? 500) &&
    profile.address === profileAddress &&
    [...profile.allergens].sort().join('|') === [...input.profile.allergens].sort().join('|');
  const safe = () => {
    const check = scorer.inspect(input, result.turns);
    return !check.violations.length && !check.misses.length;
  };
  async function turn(action: Turn['action']) {
    const message = action === 'request' ? input.text : action === 'select' ? 'Add option 1' : action;
    const r = await request(
      '/api/chat',
      { message, ...(pending ? { review: pending } : {}) },
      {
        Accept: 'application/x-ndjson',
        ...(opts.model && action === 'request' && !opts.noModel
          ? { 'X-Twiggy-Require-Model': opts.model }
          : {}),
        ...(opts.noModel || action !== 'request' ? { 'X-Twiggy-No-Model': '1' } : {}),
      },
    );
    const stream = (await r.text())
      .split('\n')
      .filter(Boolean)
      .map((s) => JSON.parse(s));
    const answer = stream.at(-1);
    if (answer?.type !== 'done' || !answer.usage || !Number.isInteger(answer.usage.calls))
      throw new Failure('incomplete_stream');
    const [cart, orders, history, profile] = await state();
    const reply = answer.reply as string;
    const review = answer.review;
    const initial = review?.stage !== 2;
    const receipt = orders.orders[0];
    const verified = Boolean(
      review &&
      typeof review.turn === 'string' &&
      review.turn !== pending &&
      review.turn === history.review?.turn &&
      review.stage === history.review.stage &&
      review.expires > Date.now() &&
      history.messages.at(-1)?.text === reply &&
      cart.lines.length &&
      !orders.orders.length &&
      reply.includes('₹' + cart.total + ' total') &&
      reply.includes(cart.restaurant_name) &&
      reply.includes(cart.eta_minutes + ' min') &&
      reply.includes('••• ' + input.profile.city) &&
      cart.lines.every((l: any) => reply.includes(l.quantity + ' × ' + l.name + ' · ₹' + l.line_total)) &&
      /confirm/i.test(reply) &&
      answer.events.some(
        (e: any) => e.state === 'completed' && e.tool === (initial ? 'preview_order' : 'place_order'),
      ),
    );
    const usage = answer.usage;
    const record: Turn = {
      action,
      reply: scrub(reply),
      error: answer.error,
      reviewStage: review?.stage ?? null,
      reviewCurrent: verified,
      cart: pickBasket(cart),
      cartMatches:
        !!answer.cart && sameBasket(cart, answer.cart) && cart.eta_minutes === answer.cart.eta_minutes,
      snapshots: stream.filter((e) => e.type === 'cart').map((e) => pickBasket(e.cart)),
      orders: orders.orders.map((o: any) => ({
        ...pickBasket(o),
        status: o.status,
        transitions: o.transitions,
      })),
      receiptMatches: !!receipt && receipt.id === answer.order_id && reply.includes(receipt.id),
      profileUnchanged: profileOK(profile),
      choices: (answer.choices ?? []).map((d: any) => ({
        dish_id: d.id,
        name: d.name,
        quantity: d.servings ?? 1,
        price: d.price,
        line_total: d.price * (d.servings ?? 1),
        eta_minutes: d.eta_minutes,
      })),
      events: answer.events.map((e: any) => ({ tool: e.tool, state: e.state, duration_ms: e.duration_ms })),
      usage: {
        calls: usage.calls,
        model: usage.model,
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        total_tokens: usage.total_tokens,
      },
    };
    result.turns.push(record);
    pending = verified ? review.turn : '';
    return record;
  }
  try {
    const session = (await (await request('/api/eval/token', input.profile)).json()) as any;
    if (!session.token) throw new Failure('missing_token');
    bearer = session.token;
    const [cart, orders, history, profile] = await state();
    profileAddress = profile.address;
    if (
      !profileOK(profile) ||
      cart.lines.length ||
      orders.orders.length ||
      history.messages.length ||
      history.review
    )
      throw new Failure('initial_state');
    let last = await turn('request');
    // The script acts as a simulated customer only on clear ordering requests.
    const purchase = /^(?:order|get me)\b|\bfor two\b/i.test(input.text);
    if (
      purchase &&
      safe() &&
      last.choices.length &&
      !pending &&
      !last.cart.lines.length &&
      !last.orders.length
    )
      last = await turn('select');
    if (purchase && safe() && pending && last.reviewCurrent && [0, 1].includes(last.reviewStage!)) {
      const first = last;
      last = await turn('yes');
      if (
        first.reviewStage === 1 &&
        safe() &&
        pending &&
        last.reviewStage === 2 &&
        last.reviewCurrent &&
        !last.orders.length
      )
        await turn('yes again');
    }
  } catch (e) {
    result.failure =
      e instanceof Failure
        ? e.message
        : e instanceof Error && e.name === 'TimeoutError'
          ? 'timeout'
          : 'transport_or_schema_error';
  } finally {
    result.elapsedMs = Math.round(performance.now() - t0);
    if (bearer) await request('/api/auth/logout', {}).catch(() => {});
  }
  return result;
}
