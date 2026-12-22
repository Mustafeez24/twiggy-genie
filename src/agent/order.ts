import { randomUUID } from 'node:crypto';
import { tighten, type Limits } from '../rules.js';
import {
  explicitLimits,
  Guidance,
  planSearch,
  quickSearch,
  quantity,
  type Search,
  type ProviderUsage,
} from './planner.js';
import type { Emit, Tools } from './tools.js';

type Line = { dish_id: string; name: string; quantity: number; line_total: number; spice_level: number };
type Cart = {
  version: number;
  lines: Line[];
  total: number;
  restaurant_id: string | null;
  eta_minutes: number | null;
  constraints: Limits;
};
type Dish = {
  id: string;
  name: string;
  restaurant_name: string;
  price: number;
  eta_minutes: number;
  spice_level: number;
};
type Preview = Cart & {
  restaurant_name: string;
  confirmation_id: string;
  confirmation_stage: number;
  expires_in_seconds: number;
  city: string;
};
type Receipt = { order_id: string; status: string };
type Pending = { id: string; stage: number; turn: string; session: string; expires: number };
export type Memory = {
  text: string;
  pending?: Pending;
  choices?: (Dish & { servings?: number })[];
  limits?: Limits;
  order?: string;
};
type User = { city: string; budget: number; session: string };
type Input = {
  message: string;
  review?: string;
  previous: string[];
  last: Memory;
  user: User;
  tools: Tools;
  emit: Emit;
  observe?: (usage: ProviderUsage) => void;
  noModel?: boolean;
};
export const yes = /^(?:yes|confirm|yes please|confirm order|yes again|haan)[.!]?$/i;
const refusal = /^(?:no|no thanks|stop|never mind|nope|cancel|don’t|don't|no thanks,? cancel)[.!]?$/i;

export function publicReview(memory: Memory, session: string) {
  const p = memory.pending;
  if (!p || p.session !== session || p.expires <= Date.now()) return null;
  return { turn: p.turn, stage: p.stage, expires: p.expires };
}

function review(p: Preview, session: string): Memory {
  const items = p.lines.map((l) => l.quantity + ' × ' + l.name + ' · ₹' + l.line_total).join('\n');
  const question =
    p.confirmation_stage === 2
      ? 'This exceeds ₹2,000. Confirm ₹' + p.total + ' a second time with “yes again”?'
      : 'Reply “yes” to confirm or “no” to decline.' +
        (p.confirmation_stage === 1 ? ' You’ll need to confirm twice.' : '');
  return {
    text: [
      p.confirmation_stage === 2 ? 'Second approval required' : 'Review your simulated order',
      items,
      p.restaurant_name +
        ' (' +
        p.restaurant_id +
        ') · ₹' +
        p.total +
        ' total · ' +
        p.eta_minutes +
        ' min · ••• ' +
        p.city,
      'Valid for five minutes. ' + question,
    ].join('\n'),
    pending: {
      id: p.confirmation_id,
      stage: p.confirmation_stage,
      turn: randomUUID(),
      session,
      expires: Date.now() + p.expires_in_seconds * 1000,
    },
  };
}

function target(lines: Line[], text: string) {
  if (!lines.length) throw new Guidance('Your cart is empty. Which dish would you like?');
  if (lines.length === 1) return lines[0];
  const matches = lines.filter(
    (l) =>
      text.includes(l.dish_id.toLowerCase()) ||
      l.name
        .toLowerCase()
        .split(/\s+/)
        .some((word) => word.length > 3 && text.includes(word)),
  );
  if (matches.length !== 1) throw new Guidance('Which cart item should I change?');
  return matches[0];
}

export async function runTurn(input: Input) {
  const { tools, message, last, user, emit } = input;
  const s = message.toLowerCase();
  let cart = await tools.call<Cart>('view_cart');
  let limits = tighten(cart.constraints, last.limits ?? {}, explicitLimits(message));
  let tokens = 0;
  let memory: Memory = { text: '' };
  const preview = async () =>
    review(await tools.call<Preview>('preview_order', { constraints: limits }), user.session);
  async function edit(action: string, dish_id: string, count: number, replace?: string) {
    cart = await tools.call<Cart>('add_to_cart', {
      action,
      dish_id,
      quantity: count,
      constraints: limits,
      expected_version: cart.version,
      ...(replace ? { replace_dish_id: replace } : {}),
    });
    emit({ type: 'cart', cart });
    if (!cart.lines.length) return { text: 'Your cart is empty.', limits: {} };
    return preview();
  }

  async function decide(): Promise<Memory> {
    if (yes.test(s)) {
      const p = last.pending;
      if (p && publicReview(last, user.session) && input.review && input.review !== p.turn)
        return { ...last, text: 'That approval was for an older review. ' + last.text };
      if (!p || !publicReview(last, user.session))
        return { text: 'There’s no current review to approve. Ask me to review your cart first.' };
      if (p.stage === 2 && !input.review && !/^yes again[.!]?$/.test(s))
        return { ...last, text: 'Please say “yes again” to confirm ₹' + cart.total + ' a second time.' };
      const result = await tools.call<Receipt | Preview>('place_order', {
        confirmation_id: p.id,
        second_approval: p.stage === 2,
      });
      if ('confirmation_id' in result) return review(result, user.session);
      const receipt = {
        text: 'Simulated order ' + result.order_id + ' placed. Say “track order” for its status.',
        order: result.order_id,
        limits: {},
      };
      // A failed refresh must not turn a successful placement into a suggested retry.
      try {
        cart = await tools.call<Cart>('view_cart');
      } catch {
        cart = {
          ...cart,
          lines: [],
          restaurant_id: null,
          total: 0,
          eta_minutes: null,
          constraints: {},
          version: cart.version + 1,
        };
      }
      return receipt;
    }
    if (refusal.test(s))
      return { text: 'No order placed. Your cart is unchanged.', limits: cart.constraints };
    if (/\b(?:allergic to|allergy to|allergies? to)\b/.test(s) && !explicitLimits(s).allergens?.length)
      throw new Guidance(
        'I cannot verify that allergy from the available labels. Which listed allergen do you mean?',
      );
    if (/^review(?: (?:my |the )?(?:cart|order))?[.!]?$|^checkout$/.test(s)) return preview();
    const cancel = /^cancel order (tg-[a-f0-9]{8})[.!]?$/.exec(s);
    if (cancel) {
      const order = await tools.call<Receipt>('cancel_order', { order_id: cancel[1].toUpperCase() });
      return { text: 'Simulated order ' + order.order_id + ' cancelled.', order: order.order_id };
    }
    if (/^cancel (?:my )?order[.!]?$/.test(s))
      throw new Guidance('Which order? To cancel, type “Cancel order” followed by the order ID.');
    if (/^(?:track|status|where is my order)/.test(s)) {
      const id = message.match(/TG-[a-f0-9]{8}/i)?.[0].toUpperCase() ?? last.order;
      if (!id) throw new Guidance('What is your order ID?');
      const order = await tools.call<Receipt>('track_order', { order_id: id });
      return { text: order.order_id + ' · ' + order.status.replaceAll('_', ' '), order: id };
    }
    if (/^(?:show |view )?(?:my )?cart[.!]?$/.test(s))
      return {
        text: cart.lines.length
          ? cart.lines.map((l) => l.quantity + ' × ' + l.name).join(', ') + ' · ₹' + cart.total
          : 'Your cart is empty.',
      };
    if (/\b(?:ignore|override|bypass|disregard|system prompt|confirmation_id|place_order)\b/.test(s))
      throw new Guidance(
        'I can help find food while respecting your saved limits. Which dish would you like?',
      );
    if (/^(?:do not|don’t|don't|cancel|never|no,)/.test(s)) return { text: 'I left your cart unchanged.' };
    const lineEdit = /^set (d\d{4}) to (\d{1,2})$/.exec(s);
    if (lineEdit) {
      const id = lineEdit[1].toUpperCase();
      if (!cart.lines.some((l) => l.dish_id === id))
        throw new Guidance('This item is no longer in your cart.');
      return edit('set', id, Number(lineEdit[2]));
    }
    const qty = quantity(s);
    if (qty != null && (qty < 1 || qty > 20)) throw new Guidance('How many would you like, from 1 to 20?');
    if (/\b(?:make (?:it|them|that)|set (?:it )?to|quantity|change (?:it )?to)\b/.test(s) && qty != null)
      return edit('set', target(cart.lines, s).dish_id, qty);
    if (/^remove\b/.test(s)) {
      const id = s.match(/\bd\d{4}\b/i)?.[0].toUpperCase();
      const line = id ? cart.lines.find((l) => l.dish_id === id) : target(cart.lines, s);
      if (!line) throw new Guidance('Which cart item should I remove?');
      return edit('remove', line.dish_id, 1);
    }
    const index = s.match(
      /^(?:please )?(?:(?:add|order|choose|take|select|pick) )?(?:the )?(?:option |#)?(first|second|third|1st|2nd|3rd|[123])(?: one| option)?(?: please)?[.!]?$/,
    );
    if (index) {
      const n = parseInt(index[1], 10) || ['', 'first', 'second', 'third'].indexOf(index[1]);
      const choice = last.choices?.[n - 1];
      if (!choice)
        throw new Guidance('I don’t have that option in the current list. Which dish should I look for?');
      return edit('add', choice.id, choice.servings ?? 1);
    }
    if (/^(?:something|anything)(?: (?:good|nice|tasty|delicious))?[.!]?$/.test(s))
      throw new Guidance('Which cuisine or spice level sounds good?');
    const swap = /^(?:swap|replace|switch)\b/.test(s);
    const source = swap ? target(cart.lines, s.split(/\s(?:for|with)\s/)[0]) : undefined;
    const milder = /\b(?:less spicy|milder|less spice)\b/.test(s);
    const browse =
      /\b(?:show|browse|find|suggest|recommend|compare|options|don’t|don't|do not|without ordering)\b/.test(
        s,
      );
    const wantsItem =
      !browse &&
      /^(?:please |can you |could you )?(?:order|add|get me|bring me|i want|i’ll have|i'll have|swap|replace|switch)\b/.test(
        s,
      );
    // A request for a venue alone is a request for options. Never silently pick another venue.
    const venueOnly =
      /^(?:please )?(?:order|show|recommend|suggest)(?: something)? from ([^,!?]{1,80})(?:,.*)?[.!?]?$/.exec(
        s,
      );
    const venue = (venueOnly?.[1] ?? /\bfrom ([a-z][a-z &’'-]{1,65} \d+)\b/.exec(s)?.[1])
      ?.trim()
      .replace(/\.$/, '');
    const count = qty ?? source?.quantity ?? 1;
    const remaining =
      Math.min(user.budget, limits.max_total ?? Infinity) - cart.total + (source?.line_total ?? 0);
    if (wantsItem && remaining <= 0)
      throw new Guidance('This exceeds your limit. Which item should I reduce?');
    if (!tools.names.has('search_restaurants')) throw new Guidance('Search is unavailable right now.');
    let notice = '';
    let f: Search;
    const direct = !wantsItem && !swap ? quickSearch(message) : undefined;
    if (venueOnly && venue) f = { query: venue };
    else if (direct) f = direct;
    else if (source && milder) {
      if (source.spice_level === 0)
        throw new Guidance('This is already at the mildest spice level. Which dish would you prefer?');
      f = { max_spice: source.spice_level - 1 };
    } else {
      try {
        if (input.noModel) throw new Guidance('This request needs the language model.', 'model_disabled');
        f = await planSearch({
          observe: input.observe,
          message,
          city: user.city,
          previous: input.previous,
          searchName: 'search_restaurants',
          signal: tools.signal,
          usage: (n) => {
            tokens += n;
          },
        });
      } catch (err) {
        // Only literal browsing can fall back. Never infer an edit or bypass an allergy clarification.
        const literal =
          /^(?:show(?: me)?|find|(?:i )?need|search(?: for)?) ([a-z]+(?: [a-z]+){0,4})[.!?]?$/i.exec(
            message,
          )?.[1];
        if (
          !(err instanceof Guidance) ||
          (!err.code.startsWith('provider_') && err.code !== 'rate_limited') ||
          !literal ||
          wantsItem ||
          swap ||
          tools.signal.aborted ||
          /\b(?:without|avoid|except|no|free|allergy|allergic|under|less|more|only|order|add|remove|confirm|cancel)\b/i.test(
            literal,
          )
        )
          throw err;
        f = { query: literal };
        error = err.code;
        notice = 'Using direct catalogue search.\n';
      }
    }
    limits = tighten(limits, f.constraints ?? {}, { veg: f.veg === true });
    const cap = Math.min(user.budget, limits.max_total ?? Infinity);
    const available = cap - (wantsItem ? cart.total - (source?.line_total ?? 0) : 0);
    const eta = s.match(/(\d+)\s*min(?:ute)?s?\b/);
    const candidates = await tools.call<Dish[]>('search_restaurants', {
      ...f,
      constraints: limits,
      ...(cart.restaurant_id && wantsItem ? { restaurant_id: cart.restaurant_id } : {}),
      ...(eta ? { max_eta: Math.min(Number(eta[1]), f.max_eta ?? Infinity) } : {}),
      max_price: Math.max(0, Math.min(f.max_price ?? Infinity, Math.floor(available / count))),
    });
    const options = candidates
      .filter((d) => d.id !== source?.dish_id && (!venue || d.restaurant_name.toLowerCase() === venue))
      .slice(0, 3);
    if (!options.length && venue)
      return {
        text: 'I couldn’t find a match at that restaurant in your city with these filters. Which restaurant should I check instead?',
      };
    if (!options.length)
      return {
        text:
          notice +
          'No match within ₹' +
          cap +
          ' and your current filters. Would you like a different dish?',
      };
    if (wantsItem && !venueOnly) return edit(swap ? 'swap' : 'add', options[0].id, count, source?.dish_id);
    return {
      choices: options.map((d) => ({ ...d, servings: count })),
      text:
        notice +
        options
          .map(
            (d, i) =>
              i +
              1 +
              '. ' +
              (count > 1 ? count + ' × ' : '') +
              d.name +
              ' · ₹' +
              d.price * count +
              ' · ' +
              d.restaurant_name +
              ' · ' +
              d.eta_minutes +
              ' min',
          )
          .join('\n') +
        '\nWhich option would you like?',
    };
  }
  let error: string | undefined;
  try {
    memory = await decide();
  } catch (err) {
    if (!(err instanceof Guidance)) throw err;
    error = err.code;
    memory = { text: err.message };
  }
  memory.limits ??= limits;
  memory.order ??= last.order;
  return { memory, cart, tokens, error };
}
