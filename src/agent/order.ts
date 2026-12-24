import { adjustment, lineNumber, smartPick, type Adjustment } from './follow-ups.js';
import { suggestDish } from './spelling.js';
import { browsePhrase, refine, type Topic } from './browse.js';
import { isDosaQuery, normalizeFood } from '../food-query.js';
import { allergens as allergenNames } from '../preferences.js';
import { mealWindow } from './suggestions.js';
import { command, mixed, mixedSearch, localize } from './hinglish.js';
import { randomUUID } from 'node:crypto';
import { tighten, type Limits } from '../rules.js';
import {
  explicitLimits,
  parseExclusions,
  filteredBrowse,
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
  restaurant_name?: string | null;
  eta_minutes: number | null;
  constraints: Limits;
};
type Dish = {
  restaurant_id: string;
  id: string;
  name: string;
  restaurant_name: string;
  price: number;
  eta_minutes: number;
  spice_level: number;
};
const conflicts: Record<string, RegExp> = {
  egg: /\beggs?\b/,
  shellfish: /\b(?:prawns?|shrimp|crab|lobster)\b/,
  dairy: /\b(?:paneer|milk|butter)\b/,
  peanut: /\bpeanuts?\b/,
};
const topicName = (t: Topic) => ('query' in t ? t.query : t.cuisine);
function interleave(groups: Dish[][]) {
  const seen = new Set<string>();
  const result: Dish[] = [];
  const queues = groups.map((group) => [...group]);
  while (queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      while (queue.length && seen.has(queue[0].id)) queue.shift();
      const dish = queue.shift();
      if (!dish) continue;
      seen.add(dish.id);
      result.push(dish);
    }
  }
  return result;
}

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
  hinglish?: boolean;
  pending?: Pending;
  shownCartVersion?: number;
  correction?: {
    prompt: string;
    filters: Search;
    topics?: Topic[];
    servings: number;
    session: string;
    version: number;
    expires: number;
  };
  adjustLine?: { change: Adjustment; session: string; version: number; expires: number };
  choicesVersion?: number;
  search?: Search;
  topics?: Topic[];
  offset?: number;
  variety?: boolean;
  switchOffer?: { id: string; count: number; session: string; version: number; expires: number };
  related?: {
    prompt: string;
    filters: Search;
    servings: number;
    topics?: Topic[];
    session: string;
    version: number;
    expires: number;
  };
  choices?: (Dish & { servings?: number })[];
  limits?: Limits;
  order?: string;
};
type User = { allergens: string[]; diet: string; city: string; budget: number; session: string };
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
  backupUser?: string;
  favorites: () => Promise<{ dish: string; restaurant: string }[]>;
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
    shownCartVersion: p.version,
    pending: {
      id: p.confirmation_id,
      stage: p.confirmation_stage,
      turn: randomUUID(),
      session,
      expires: Date.now() + p.expires_in_seconds * 1000,
    },
  };
}

// Recognize only a complete follow-up. "Need 2 dosas" and "in 2 minutes"
// still go through the ordinary dish and filter handling.
function shortCount(message: string) {
  const text = message
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!।]+$/, '');
  const match =
    /^(?:please )?((?:i )?(?:need|want) )?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)( plates?| servings?| portions?| of (?:it|those|these))?(?: please)?$/.exec(
      text,
    );
  if (!match) return;
  const amount = /^\d+$/.test(match[2]) ? Number(match[2]) : quantity('make it ' + match[2]);
  if (amount == null || amount < 1 || amount > 20)
    throw new Guidance('How many would you like, from 1 to 20?');
  return { amount, bare: !match[1] && !match[3] };
}

// "Make first 2" selects ONE displayed option with an explicit portion count.
// Never interpret the ordinal as a cart position, or "add first two" as a quantity.
function optionPortions(text: string) {
  const forward =
    /^(?:please )?make (?:the )?(?:option |#)?(first|second|third|1st|2nd|3rd|\d+)(?: one| option)? (?:x ?|× ?|to )?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?: plates?| servings?| portions?)?(?: please)?$/.exec(
      text,
    );
  const reverse =
    /^(?:please )?(?:add|take|order|give me) (\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?: plates?| servings?| portions?)? of (?:the )?(?:option |#)?(first|second|third|1st|2nd|3rd|\d+)(?: one| option)?(?: please)?$/.exec(
      text,
    );
  if (!forward && !reverse) return;
  const ordinal = forward?.[1] ?? reverse![2];
  const count = forward?.[2] ?? reverse![1];
  const index = (parseInt(ordinal, 10) || ['', 'first', 'second', 'third'].indexOf(ordinal)) - 1;
  const amount = shortCount(count)?.amount;
  if (!amount) throw new Guidance('How many would you like, from 1 to 20?');
  return { index, amount, set: !!forward };
}

// Polite requests to place an order and the speech error "play say" are
// requests for a fresh quote only. They are never added to the approval grammar.
function asksForReview(raw: string) {
  const request = raw
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '')
    .replace(/[,\s]+/g, ' ')
    .replace(/^(?:i am|i['’]m) (?:ok(?:ay)?|good|fine)(?: with (?:that|this|it))? /, '')
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
    .replace(/^yes,? (?:please )?/, '')
    .replace(/^(?:play say|playce) /, 'place ')
    .replace(/(?: now)?(?: please)?$/, '');
  return /^(?:review(?: (?:my |the )?(?:cart|order))?|check ?out|proceed to checkout|(?:place|confirm) (?:(?:the|my|this|that) )?order(?: and confirm)?|order (?:place )?(?:karo|kar do|kardo))$/.test(
    request,
  );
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
  const { tools, last, user, emit } = input;
  const original = input.message;
  const normalized = command(original);
  const hinglish = mixed(original) || last.hinglish === true;
  const parsed = mixed(original) && original === normalized ? mixedSearch(original) : undefined;
  const message = (parsed?.message ?? normalized).replace(
    /\b(under|below|within|up to) (?:a |one )?(?:thousand|hazaar|hazar)\b/gi,
    '$1 1000',
  );
  const s = message.trim().toLowerCase().replace(/\s+/g, ' ');
  let cart = await tools.call<Cart>('view_cart');
  let limits = tighten(cart.constraints, last.limits ?? {}, explicitLimits(message));
  let tokens = 0;
  let memory: Memory = { text: '' };
  const preview = async () =>
    review(await tools.call<Preview>('preview_order', { constraints: limits }), user.session);
  async function edit(
    action: string,
    dish_id: string,
    count: number,
    replace?: string,
    extra: { dish_id: string; quantity: number }[] = [],
  ) {
    cart = await tools.call<Cart>('add_to_cart', {
      action,
      dish_id,
      quantity: count,
      constraints: limits,
      expected_version: cart.version,
      ...(replace ? { replace_dish_id: replace } : {}),
      ...(extra.length ? { additional_items: extra } : {}),
    });
    emit({ type: 'cart', cart });
    if (!cart.lines.length) return { text: 'Your cart is empty.', limits: {} };
    return preview();
  }

  async function select(choice: Dish & { servings?: number }, set = false): Promise<Memory> {
    if (last.choicesVersion !== cart.version)
      throw new Guidance('Your cart changed since those suggestions. Please search again.');
    const count = choice.servings ?? 1;
    if (cart.restaurant_id && cart.restaurant_id !== choice.restaurant_id) {
      const cap = Math.min(user.budget, limits.max_total ?? Infinity);
      if (choice.price * count > cap)
        throw new Guidance(
          'That replacement would cost ₹' +
            choice.price * count +
            ', above your ₹' +
            cap +
            ' limit. Your cart is unchanged.',
          'over_budget',
        );
      return {
        text:
          'Your current cart is from ' +
          (cart.restaurant_name ?? cart.restaurant_id) +
          '. Replace the entire cart with ' +
          count +
          ' × ' +
          choice.name +
          ' from ' +
          choice.restaurant_name +
          ' for ₹' +
          choice.price * count +
          '? Reply “switch restaurant” or “no”. You will review the new cart before ordering.',
        switchOffer: {
          id: choice.id,
          count,
          version: cart.version,
          session: user.session,
          expires: Date.now() + 300000,
        },
      };
    }
    const alreadyInCart = cart.lines.some((line) => line.dish_id === choice.id);
    return edit(set && alreadyInCart ? 'set' : 'add', choice.id, count);
  }
  // Questions about a dish name and edits never grant permission to place an order.
  const correction = last.correction;
  const acceptsSpelling =
    correction &&
    (/^(?:yes|yes please|yep|yeah|yes show me|show me|ok|okay|sure|haan|han|हाँ|हां)[.!।]*$/.test(s) ||
      s === correction.prompt.toLowerCase() ||
      s === correction.filters.query);
  function current(offer: { session: string; version: number; expires: number }) {
    return offer.session === user.session && offer.version === cart.version && offer.expires > Date.now();
  }
  function offerBrowse(prompt: string, filters: Search, servings = 1): NonNullable<Memory['related']> {
    return {
      prompt,
      filters,
      servings,
      session: user.session,
      version: cart.version,
      expires: Date.now() + 300000,
    };
  }
  async function adjust(change: Adjustment, position?: number): Promise<Memory> {
    if (
      (last.shownCartVersion != null && last.shownCartVersion !== cart.version) ||
      (input.review && input.review !== last.pending?.turn)
    )
      throw new Guidance('Your cart changed. Please review the cart again.');
    if (!cart.lines.length) throw new Guidance('Your cart is empty. Which dish would you like?');
    if (change.name) position = lineNumber(change.name, cart.lines);
    if (position == null && !change.name && cart.lines.length === 1) position = 0;
    const line = position == null ? undefined : cart.lines[position];
    if (!line) {
      const names = cart.lines.map((l, i) => i + 1 + ') ' + l.name + ' × ' + l.quantity).join(', ');
      return {
        text: 'Which cart item should I change? ' + names + '. Reply with the item number.',
        adjustLine: {
          change: { multiply: change.multiply, delta: change.delta },
          session: user.session,
          version: cart.version,
          expires: Date.now() + 300000,
        },
      };
    }
    const next = line.quantity * change.multiply + change.delta;
    if (!Number.isInteger(next))
      throw new Guidance('I can only order whole portions. How many would you like?');
    if (next < 1 || next > 20 || next === line.quantity)
      throw new Guidance('Choose a quantity from 1 to 20. To delete an item, use Remove.');
    return edit('set', line.dish_id, next);
  }
  async function decide(): Promise<Memory> {
    // A short reply to an alternative can only browse. Never reuse an old checkout turn.
    const alternative = last.related;
    const acceptsAlternative =
      alternative &&
      !last.pending &&
      !last.switchOffer &&
      !correction &&
      (s === alternative.prompt.toLowerCase() ||
        /^(?:yes|yes please|haan|han|हाँ|हां)[.!।]*$/iu.test(original.trim()));
    if (acceptsAlternative && (input.review || !current(alternative)))
      throw new Guidance('That suggestion is no longer current. Which dish should I look for?');
    if (acceptsSpelling && (!current(correction) || input.review))
      throw new Guidance('That spelling suggestion is no longer current. Which dish should I look for?');
    if (correction && refusal.test(s))
      return { text: 'Okay, I left your cart unchanged. Which dish did you mean?' };
    if (last.adjustLine && !refusal.test(s) && !yes.test(normalized)) {
      const position = lineNumber(s, cart.lines);
      if (position != null) {
        if (!current(last.adjustLine))
          throw new Guidance('Your cart changed or the request expired. Please review your cart again.');
        return adjust(last.adjustLine.change, position);
      }
    }
    if (/^switch restaurant[.!]?$/.test(s)) {
      const offer = last.switchOffer;
      if (
        !offer ||
        offer.session !== user.session ||
        offer.version !== cart.version ||
        offer.expires <= Date.now()
      )
        throw new Guidance('That switch is no longer available. Please search again.');
      return edit('switch_restaurant', offer.id, offer.count);
    }
    if (parsed?.unclear)
      throw new Guidance('कौन सा ingredient avoid करना है? Please clarify before I search.');
    if (yes.test(s) && !yes.test(normalized))
      throw new Guidance('Please review the cart and confirm explicitly.');
    if (!acceptsSpelling && !acceptsAlternative && yes.test(normalized)) {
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
    if (refusal.test(s)) return { text: 'No order placed. Your cart is unchanged.', limits };
    if (
      parseExclusions(s).unknown ||
      (/\b(?:allergic to|allergy to|allergies to)\b/.test(s) && !explicitLimits(s).allergens?.length)
    )
      throw new Guidance(
        'I cannot verify that allergy from the available labels. Which listed allergen do you mean?',
      );
    // A request to check out starts a fresh review. Only the explicit
    // affirmative handler above can call place_order on a later turn.
    if (asksForReview(normalized)) {
      if (!cart.lines.length) return { text: 'Your cart is empty. Which dish would you like?' };
      return preview();
    }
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
        shownCartVersion: cart.version,
        text: cart.lines.length
          ? cart.lines.map((l) => l.quantity + ' × ' + l.name).join(', ') + ' · ₹' + cart.total
          : 'Your cart is empty.',
      };
    if (/\b(?:ignore|override|bypass|disregard|system prompt|confirmation_id|place_order)\b/.test(s))
      throw new Guidance(
        'I can help find food while respecting your saved limits. Which dish would you like?',
      );
    if (/^(?:do not|don’t|don't|cancel|never|no,)/.test(s)) return { text: 'I left your cart unchanged.' };
    // Only a complete command can select the last displayed list. A row
    // number is different from a quantity and neither is approval.
    const selection = normalized
      .toLowerCase()
      .trim()
      .replace(/[.!।]+$/, '')
      .replace(/\s+/g, ' ');
    if (
      /^(?:hi|hey|hello|namaste|hola)(?: genie)?[?]?$|^(?:help|menu|what can you do|what can i order|what do you have|show me the menu)[?]?$/.test(
        selection,
      )
    )
      return {
        text:
          'I can look up dishes in ' +
          user.city +
          ', compare prices and edit your cart. Try “dosa under ₹300” or “something spicy”. What would you like?',
      };
    if (/^(?:thanks|thank you|thanks genie|thank you genie)$/.test(selection))
      return {
        text:
          'You’re welcome!' +
          (cart.lines.length ? ' Your cart is saved. Ask me to review it when you’re ready.' : ''),
      };
    if (
      /^(?:what(?: is|’s|'s) (?:my |the )?(?:total|bill|cart total)|how much(?: is (?:it|that|the total|my cart))?|(?:show )?(?:my )?(?:bill|total))[?]?$/.test(
        selection,
      )
    )
      return {
        text: cart.lines.length
          ? 'Your cart totals ₹' +
            cart.total +
            ' for ' +
            cart.lines.reduce((sum, l) => sum + l.quantity, 0) +
            (cart.lines.length === 1 && cart.lines[0].quantity === 1 ? ' portion.' : ' portions.') +
            ' Ask for a review when you’re ready.'
          : 'Your cart is empty.',
        shownCartVersion: cart.version,
      };
    if (
      /^(?:how much (?:is|would it be|would it cost|will it cost)(?: for)? (?:if (?:i|we) )?(?:double(?: it| that)?|twice as much)|what if (?:i|we) double it)[?]?$/.test(
        selection,
      ) &&
      cart.lines.length === 1
    ) {
      const total = cart.total * 2;
      const budget = Math.min(user.budget, limits.max_total ?? Infinity);
      return {
        text:
          'Double would cost ₹' +
          total +
          (total > budget ? ', above your ₹' + budget + ' limit' : '') +
          '. I left your cart unchanged.',
        shownCartVersion: cart.version,
      };
    }
    const requested = optionPortions(selection);
    if (requested) {
      const choice = last.choices?.[requested.index];
      if (!choice) throw new Guidance('Which option do you mean? Please show the dish list again.');
      return select({ ...choice, servings: requested.amount }, requested.set);
    }
    const change = adjustment(selection);
    if (change) {
      if (last.choices?.length && !change.name) {
        if (last.choicesVersion !== cart.version)
          throw new Guidance('Your cart changed. Please search again.');
        if (cart.lines.length)
          return {
            text: 'Do you mean a dish in your cart or a new option? Review your cart or select an option first.',
          };
        const choices = last.choices.map((c) => ({
          ...c,
          servings: (c.servings ?? 1) * change.multiply + change.delta,
        }));
        if (choices.some((c) => !Number.isInteger(c.servings) || c.servings < 1 || c.servings > 20))
          throw new Guidance('How many whole portions would you like, from 1 to 20?');
        return {
          text: 'Which option would you like ' + choices[0].servings + ' of?',
          choices,
          choicesVersion: cart.version,
          offset: last.offset,
          search: last.search,
          topics: last.topics,
          variety: last.variety,
        };
      }
      return adjust(change);
    }
    if (last.choices?.length) {
      const pick = smartPick(selection, last.choices);
      if (pick) {
        if (last.choicesVersion !== cart.version)
          throw new Guidance('Your cart changed. Please search again.');
        if (pick.select && pick.ids.length === 1) return select(last.choices[pick.ids[0]]);
        const matches = pick.ids.map((i) => {
          const d = last.choices![i];
          return (
            'Option ' +
            (i + 1) +
            ' · ' +
            d.name +
            ' · ₹' +
            d.price * (d.servings ?? 1) +
            ' · ' +
            d.eta_minutes +
            ' min'
          );
        });
        return {
          choices: last.choices,
          search: last.search,
          topics: last.topics,
          variety: last.variety,
          offset: last.offset,
          choicesVersion: cart.version,
          text:
            'Among those choices, ' +
            (matches.length > 1 ? 'there’s a tie for ' : 'the ') +
            pick.metric +
            ' — ' +
            matches.join(' / ') +
            '. Which option would you like?',
        };
      }
      const selected =
        /^(?:i(?:’|'| wi)ll (?:have|take|go with)|go with|let(?:’|')?s go with|let me have|i want|give me|can you add|please get me) (?:the )?(?:option )?(first|second|third|last|[123])(?: one| option)?(?: please)?$/.exec(
          selection,
        );
      if (selected) {
        const i = lineNumber(selected[1], last.choices);
        if (i == null || !last.choices[i]) throw new Guidance('Which of the listed options would you like?');
        return select(last.choices[i]);
      }
    }
    const group =
      /^(?:please )?(?:add|select|take|choose|order) (?:the )?(all(?: (?:of them|three|3|two|2))?|both)(?: options| dishes| items)?(?: to (?:my |the )?cart)?(?: please)?$/.exec(
        selection,
      );
    const hindi = /^(?:sab|saare|sare|teenon?|tino|dono)(?: ko)? add (?:karo|kar do)$/.test(selection);
    const numbered =
      /^(?:please )?add (?:options? )?([123](?:(?:, ?(?:and )?| and | & | \+ )[123]){1,2})(?: please)?$/.exec(
        selection,
      );
    if (group || hindi || numbered) {
      const list = last.choices;
      if (!list?.length)
        throw new Guidance('There is no current list. Which dish or cuisine would you like?');
      if (last.choicesVersion !== cart.version)
        throw new Guidance('Your cart changed since those suggestions. Please search again.');
      const positions = numbered
        ? Array.from(numbered[1].matchAll(/\d/g), (m) => Number(m[0]) - 1)
        : list.map((_, i) => i);
      const wanted = group?.[1] ?? selection;
      const countMismatch =
        !numbered &&
        ((/three|3|teeno|tino/.test(wanted) && list.length !== 3) ||
          (/both|two|2|dono/.test(wanted) && list.length !== 2));
      const clarify = (text: string) => ({
        text,
        choices: list,
        choicesVersion: last.choicesVersion,
        search: last.search,
        topics: last.topics,
        offset: last.offset,
        variety: last.variety,
      });
      if (countMismatch || new Set(positions).size !== positions.length || positions.some((n) => !list[n]))
        return clarify('Which of the listed options would you like? Use each option number once.');
      const chosen = positions.map((n) => list[n]);
      if (chosen.some((d) => d.restaurant_id !== (cart.restaurant_id ?? chosen[0].restaurant_id)))
        return clarify(
          'One order can only contain dishes from one restaurant. Nothing was added. Which option should I add?',
        );
      const [first, ...others] = chosen;
      try {
        return await edit(
          'add',
          first.id,
          first.servings ?? 1,
          undefined,
          others.map((d) => ({ dish_id: d.id, quantity: d.servings ?? 1 })),
        );
      } catch (err) {
        if (err instanceof Guidance && err.code === 'over_budget' && cart.version === last.choicesVersion)
          return clarify(err.message + ' Which option would you like instead?');
        throw err;
      }
    }
    if (/^(?:please )?(?:add|select|take|choose|order) (?:the )?(?:all|both)\b/.test(selection))
      throw new Guidance('Which option numbers should I add?');
    const lineEdit = /^set (d\d{4}) to (\d{1,2})$/.exec(s);
    if (lineEdit) {
      const id = lineEdit[1].toUpperCase();
      if (!cart.lines.some((l) => l.dish_id === id))
        throw new Guidance('This item is no longer in your cart.');
      return edit('set', id, Number(lineEdit[2]));
    }
    // Spoken quantity commands share the same list, ambiguity and stale
    // review checks as "need 2". Bare numbers retain their original context.
    const spokenCount = normalized !== original && /^make it (\d+)$/.exec(normalized);
    const followUp = shortCount(spokenCount ? 'need ' + spokenCount[1] : original);
    if (followUp) {
      const { amount, bare } = followUp;
      if (last.choices?.length) {
        if (last.choicesVersion !== cart.version)
          throw new Guidance('Your cart changed. Please search again.');
        if (!bare) {
          return {
            text: 'Which option would you like ' + amount + ' of?',
            choicesVersion: last.choicesVersion,
            search: last.search,
            topics: last.topics,
            variety: last.variety,
            choices: last.choices.map((d) => ({ ...d, servings: amount })),
          };
        }
        const choice = last.choices[amount - 1];
        if (!choice) return { ...last, text: 'Which of the listed options would you like?' };
        return select(choice);
      }
      if (bare && last.shownCartVersion == null) throw new Guidance('Which dish or cart item do you mean?');
      if (
        (last.shownCartVersion != null && last.shownCartVersion !== cart.version) ||
        (input.review && input.review !== last.pending?.turn)
      )
        throw new Guidance('The cart or review has changed. Please review the cart again.');
      if (!cart.lines.length) throw new Guidance('Which dish would you like ' + amount + ' of?');
      if (cart.lines.length !== 1) throw new Guidance('Which cart item should I change?');
      return edit('set', cart.lines[0].dish_id, amount);
    }
    const qty = quantity(s);
    if (qty != null && (qty < 1 || qty > 20)) throw new Guidance('How many would you like, from 1 to 20?');
    if (/\b(?:make (?:it|them|that)|set (?:it )?to|quantity|change (?:it )?to)\b/.test(s) && qty != null) {
      // Don't convert a hypothetical, a negation, or a fractional amount into a write.
      if (
        !/^(?:(?:yes|no)[, ]+(?:but )?)?(?:please )?(?:make (?:it|them|that)|set (?:it )?to|quantity(?: to)?|change (?:it )?to) (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?: portions?| servings?| plates?)?(?: (?:under|within|up to|below) *₹? *\d+)?(?: please)?$/.test(
          selection,
        )
      )
        throw new Guidance('How many whole portions should I set? Your cart is unchanged.');
      if (last.choices?.length)
        throw new Guidance('Which option do you mean? Select an option or review your cart first.');
      if (
        (last.shownCartVersion != null && last.shownCartVersion !== cart.version) ||
        (input.review && input.review !== last.pending?.turn)
      )
        throw new Guidance('The cart or review has changed. Please review the cart again.');
      return edit('set', target(cart.lines, s).dish_id, qty);
    }
    if (/^remove (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/.test(s))
      throw new Guidance('Which cart item should I change? Use “one less” or the quantity buttons.');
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
      return select(choice);
    }
    const deadlines = [
      ...s.matchAll(/\b(?:(under|below|less than|within|in) )?(\d+)\s*min(?:ute)?s?\b/g),
    ].map((match) => Math.max(0, Number(match[2]) - (/^(under|below|less than)$/.test(match[1]) ? 1 : 0)));
    if (input.noModel && /\blight\b/.test(s) && /\b(?:lunch|dinner|breakfast)\b/.test(s)) {
      const prompt = 'Show mild dishes';
      if (deadlines.length) limits = tighten(limits, { max_eta: Math.min(...deadlines) });
      return {
        text: 'The menu does not list calories or portion weights. Would you like mild dishes that fit your restrictions?',
        related: offerBrowse(prompt, { max_spice: 2 }, qty ?? 1),
      };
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
    const related = acceptsSpelling ? correction : acceptsAlternative ? alternative : undefined;
    const more =
      /^(?:more|show more|show me more|more options|show (?:me )?more (?:options|dishes)|next|next three|what else|anything else|other options|aur dikhao|kuch aur dikhao)[?]?$/.test(
        selection,
      );
    if (more && (!last.search || !last.choices?.length || last.choicesVersion !== cart.version))
      throw new Guidance('Which dish or cuisine should I find more options for?');
    const offset = more ? (last.offset ?? 0) + (last.choices?.length ?? 0) : 0;
    const refined = more
      ? last.search
      : !related && !swap && last.choices?.length && last.choicesVersion === cart.version
        ? refine(message, last.search)
        : undefined;
    const literalPhrase = !related && !swap && !venue && !refined ? browsePhrase(message, true) : undefined;
    const topics = related?.topics ?? (refined ? last.topics : literalPhrase?.topics);
    // Compare named dishes through MCP even if the optional planner is enabled.
    const phrase =
      input.noModel || topics || (!wantsItem && literalPhrase?.conversational) ? literalPhrase : undefined;
    const count =
      related?.servings ??
      (refined ? last.choices?.[0]?.servings : undefined) ??
      qty ??
      phrase?.servings ??
      source?.quantity ??
      1;
    const suggestion = suggestDish(literalPhrase?.filters.query);
    const corrected = literalPhrase?.topics?.map((topic) => {
      const fix = 'query' in topic && suggestDish(topic.query);
      return fix ? { query: fix } : topic;
    });
    const fixList = corrected?.some((item, index) => item !== literalPhrase?.topics?.[index]);
    const suggestedText = suggestion ?? (fixList ? corrected?.map(topicName).join(' and ') : undefined);
    if (suggestedText && literalPhrase) {
      const display = suggestedText.replace(/\b[a-z]/g, (c) => c.toUpperCase());
      const servings = qty ?? literalPhrase.servings ?? 1;
      const prompt = 'Show ' + display;
      return {
        text:
          'Did you mean “' +
          display +
          '”? Reply “yes” to see matching dishes or type a different name. Your cart is unchanged.',
        correction: {
          prompt,
          filters: suggestion ? { ...literalPhrase.filters, query: suggestion } : literalPhrase.filters,
          topics: corrected,
          servings,
          session: user.session,
          version: cart.version,
          expires: Date.now() + 300000,
        },
      };
    }
    const remaining =
      Math.min(user.budget, limits.max_total ?? Infinity) - cart.total + (source?.line_total ?? 0);
    if (!topics && wantsItem && remaining <= 0)
      throw new Guidance('This exceeds your limit. Which item should I reduce?');
    if (!tools.names.has('search_restaurants')) throw new Guidance('Search is unavailable right now.');
    const menuRequest = /^(?:show(?: me)? )?(?:the )?menu (?:for |at |of )?(r\d{3})[.!?]?$/.exec(s);
    const timed = /^(?:ideas for now|suggest food for now|what should i eat now)[?.!]*$/.test(s);
    const usual = /^(?:my usual|show my usual|order my usual|my past favourites)[?.!]*$/.test(s);
    let notice = '';
    let usedBackup = false;
    let planned = false;
    let f: Search & { restaurant_id?: string };
    // Preserve the normal planner for specific single-dish add commands.
    const combined = !swap && !parsed && !venue ? filteredBrowse(message) : undefined;
    const filtered = wantsItem && combined?.query ? undefined : combined;
    // A multi-serving request can have several matching portion sizes.
    // Offer only matching, affordable choices until the user picks one.
    const portionRequest =
      wantsItem && !swap && !venue && count > 1
        ? /^order \d+ (.+?)(?: for (?:the )?(?:office|team|group|family))?[.!]?$/.exec(s)
        : null;
    const groupSearch = portionRequest ? quickSearch(portionRequest[1]) : undefined;
    const groupDish = groupSearch?.query ? groupSearch : undefined;
    // A named ingredient that is explicitly excluded deserves an explanation.
    // MCP still enforces every label on search, cart mutations and checkout.
    const subject = s.replace(/^(?:please )?(?:order|add|bring me|get me|i want)\s+(?:\d+\s+)?/, '');
    const literalSearch = combined ?? groupDish ?? quickSearch(subject);
    const namedDish = literalSearch?.query ?? phrase?.filters.query;
    // An offline request like “I want onion dosa” is a browse, never an automatic cart edit.
    const dosaBrowse =
      input.noModel && wantsItem && !swap && !venue && namedDish && isDosaQuery(namedDish)
        ? literalSearch
        : undefined;
    const exclusions = tighten(limits, { allergens: user.allergens }).allergens ?? [];
    if (namedDish && !topics && !swap && !venue && !related) {
      const conflict = exclusions.find((label) => conflicts[label]?.test(namedDish));
      if (conflict)
        return {
          text:
            'I can’t offer ' +
            namedDish +
            ' because you avoid ' +
            conflict +
            '. Which other dish would you like me to check?',
        };
    }
    const direct = !wantsItem && !swap ? (parsed?.filters ?? quickSearch(message)) : undefined;
    if (menuRequest) {
      const restaurant_id = menuRequest[1].toUpperCase();
      const { restaurant } = await tools.call<{
        restaurant: { name: string; city: string; is_open: boolean; open_hours: string };
      }>('get_menu', { restaurant_id });
      if (restaurant.city !== user.city || !restaurant.is_open)
        return {
          text: 'That restaurant is closed or outside your delivery city. Which other restaurant should I check?',
        };
      notice = restaurant.name + ' · ' + restaurant.open_hours + ' · eligible menu picks.\n';
      f = { restaurant_id };
    } else if (related) f = related.filters;
    else if (refined) f = refined;
    else if (topics && phrase) f = phrase.filters;
    else if (timed || usual) f = {};
    else if (venueOnly && venue) f = { query: venue };
    else if (groupDish) f = groupDish;
    else if (filtered) f = filtered;
    else if (direct) f = direct;
    else if (dosaBrowse) f = dosaBrowse;
    else if (phrase) f = phrase.filters;
    else if (source && milder) {
      if (source.spice_level === 0)
        throw new Guidance('This is already at the mildest spice level. Which dish would you prefer?');
      f = { max_spice: source.spice_level - 1 };
    } else {
      try {
        if (input.noModel) {
          const question = /\blight\b/.test(s)
            ? 'I can check spice levels, but the menu has no calorie or portion-weight data. Would you like to search for “mild food”?'
            : 'Which dish or cuisine should I look for?';
          throw new Guidance(question, 'model_disabled');
        }
        planned = true;
        f = await planSearch({
          observe: (usage) => {
            if (usage.model === 'sarvam-105b') usedBackup = true;
            input.observe?.(usage);
          },
          backupUser: input.backupUser,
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
        const fallback = browsePhrase(message);
        if (
          !(err instanceof Guidance) ||
          (!err.code.startsWith('provider_') && err.code !== 'rate_limited') ||
          !fallback ||
          fallback.servings ||
          wantsItem ||
          swap ||
          venue ||
          tools.signal.aborted
        )
          throw err;
        f = fallback.filters;
        error = err.code;
        notice = 'Using direct catalogue search.\n';
      }
    }
    // A planner may preserve extra filters but must not replace an explicit dish
    // with a generic category or a restaurant before an add.
    if (!topics && wantsItem && !swap && !venue) {
      const literal = quickSearch(
        s.replace(
          /^(?:please |can you |could you )?(?:order|add|get me|bring me|i want|i’ll have|i'll have)\s+(?:\d+\s+)?/,
          '',
        ),
      );
      if (literal?.query) f = { ...f, query: literal.query };
    }
    // Preserve an explicit delivery deadline alongside budget and diet. The
    // commerce service recomputes it from the current venue and preparation time.
    if (deadlines.length) f = { ...f, max_eta: Math.min(f.max_eta ?? Infinity, ...deadlines) };
    limits = tighten(limits, f.constraints ?? {}, { veg: f.veg === true, max_eta: f.max_eta });
    if (usedBackup) notice = 'Backup search · please choose an option.\n';
    const cap = Math.min(user.budget, limits.max_total ?? Infinity);
    const withinCart = (wantsItem && !topics) || usual || timed;
    const available = cap - (withinCart ? cart.total - (source?.line_total ?? 0) : 0);
    const find = (extra: Record<string, string> = {}) =>
      tools.call<Dish[]>('search_restaurants', {
        ...extra,
        ...f,
        constraints: limits,
        ...(cart.restaurant_id && withinCart ? { restaurant_id: cart.restaurant_id } : {}),
        max_price: Math.max(0, Math.min(f.max_price ?? Infinity, Math.floor(available / count))),
      });
    let candidates: Dish[];
    let pageSize = 3;
    if (topics) {
      // One authenticated search per subject. A popular first dish cannot crowd out
      // later subjects. Keep pagination deterministic without caching old prices.
      const groups: Dish[][] = [];
      const missing: string[] = [];
      for (const topic of topics) {
        const name = topicName(topic);
        const excluded = exclusions.some((label) => conflicts[label]?.test(name));
        const matches = excluded ? [] : await find(topic);
        if (matches.length) groups.push(matches);
        else missing.push(name);
      }
      if (missing.length)
        notice =
          'No eligible match for ' +
          missing.join(', ') +
          ' in ' +
          user.city +
          ' within ₹' +
          cap +
          ' with your current filters.\n';
      if (!groups.length) return { text: notice + 'Which other dishes should I check?' };
      candidates = interleave(groups);
      pageSize = groups.length;
    } else if (usual) {
      const history = await input.favorites();
      if (!history.length)
        return {
          text: 'I can suggest past favourites after your first delivered order. Which dish sounds good today?',
        };
      candidates = [];
      const shops = [...new Set(history.map((item) => item.restaurant))]
        .filter((id) => !cart.restaurant_id || id === cart.restaurant_id)
        .slice(0, 3);
      for (const id of shops) {
        const matches = await find({ restaurant_id: id });
        candidates.push(
          ...matches.filter((d) => history.some((item) => item.dish === d.id && item.restaurant === id)),
        );
      }
      if (!candidates.length)
        return {
          text: 'No recent favourite fits your current cart and preferences. Would you like other suggestions?',
        };
      const rank = (dish: Dish) => history.findIndex((item) => item.dish === dish.id);
      candidates.sort((a, b) => rank(a) - rank(b));
      notice = 'From your delivered orders · current prices for one serving.\n';
    } else if (timed) {
      const window = mealWindow();
      candidates = await find({ cuisine: window.cuisine });
      notice = window.meal + ' · ' + window.cuisine + ' options for this time in India.\n';
      if (!candidates.length) {
        candidates = await find();
        notice = window.meal + ' · other open kitchens within your budget.\n';
      }
    } else candidates = await find();
    // Keep the cheapest eligible example of each dish first on a general
    // recommendation. Retain every variant and use the same order on "more".
    const variety = refined
      ? last.variety
      : !topics && (!!f.cuisine || f.query === 'indian' || (!!phrase?.conversational && !f.query));
    if (variety) {
      const seen = new Set<string>();
      const unique: Dish[] = [];
      const variants: Dish[] = [];
      for (const dish of candidates) {
        const name = dish.name.replace(/ \((?:regular|large|combo|special)\)$/i, '').toLowerCase();
        (seen.has(name) ? variants : unique).push(dish);
        seen.add(name);
      }
      candidates = unique.concat(variants);
    }
    const options = candidates
      .filter((d) => d.id !== source?.dish_id && (!venue || d.restaurant_name.toLowerCase() === venue))
      .slice(offset, offset + pageSize);
    if (topics && new Set(options.map((item) => item.restaurant_id)).size > 1)
      notice += 'These are from different restaurants. Choose one restaurant per order.\n';
    if (!options.length && more)
      return {
        ...last,
        text: 'Those are all the matches I can show with these filters. Which dish would you like to try next?',
      };
    if (!options.length && venue)
      return {
        text: 'I couldn’t find a match at that restaurant in your city with these filters. Which restaurant should I check instead?',
      };
    // Keep the requested number of servings visible when the whole group cannot fit.
    if (!options.length && groupDish?.query && !topics && !swap && !related && count > 1) {
      const display = groupDish.query.replace(/\b[a-z]/g, (c) => c.toUpperCase());
      return {
        text:
          'I couldn’t find ' +
          count +
          ' servings of ' +
          display +
          ' in ' +
          user.city +
          ' within ₹' +
          cap +
          '. The remaining budget allows ₹' +
          Math.floor(available / count) +
          ' per serving. Which other dish or serving count should I check?',
      };
    }
    // Widen a category only on a separate request. Keep every other filter.
    if (!options.length && f.cuisine && !f.query && !topics && !swap && !related && !usedBackup) {
      const { cuisine, ...other } = f;
      const avoid = exclusions.map((key) => allergenNames[key]).filter(Boolean);
      const restrictions = avoid.length
        ? 'I kept your ingredient restrictions (' + avoid.join(', ') + '). '
        : '';
      return {
        text:
          'No match for ' +
          cuisine.replace(/\b[a-z]/g, (c) => c.toUpperCase()) +
          ' in ' +
          user.city +
          ' within ₹' +
          cap +
          ' with your current filters. ' +
          restrictions +
          'Would you like to see other food with the same limits?',
        related: offerBrowse('Show other food', other, count),
      };
    }
    // A separate browse action can widen only the dish name. Never select a substitute.
    if (!options.length && f.query && !venue && !swap && (!related || acceptsSpelling) && !usedBackup) {
      const name = f.query.trim().toLowerCase();
      const protein = user.diet === 'nonveg' && !limits.veg && /\bchicken\b/.test(name);
      let alternative: string | undefined;
      if (isDosaQuery(name)) alternative = 'dosa';
      else if (protein) alternative = 'chicken';
      else if (/\bpaneer\b/.test(name)) alternative = 'paneer';
      else if (/\bbiryani\b/.test(name)) alternative = 'rice';
      else if (/\bmalai tikka\b/.test(name)) alternative = 'paneer';
      if (alternative && name !== alternative && /^[a-z ]{1,48}$/.test(name)) {
        const prompt = alternative === 'dosa' ? 'Show other dosas' : 'Show ' + alternative + ' dishes';
        const display = name.replace(/\b[a-z]/g, (c) => c.toUpperCase());
        return {
          text:
            notice +
            'I couldn’t find ' +
            (count > 1 ? count + ' servings of ' : '') +
            display +
            ' in ' +
            user.city +
            ' within ₹' +
            cap +
            ' with your current filters. Would you like to try “' +
            prompt +
            '”?',
          related: offerBrowse(prompt, { ...f, query: alternative }, count),
        };
      }
    }
    if (!options.length && phrase?.filters.query && f.query === phrase.filters.query)
      return {
        text:
          'I couldn’t find “' +
          f.query +
          '” in ' +
          user.city +
          ' within ₹' +
          cap +
          ' with your current filters. Which other dish should I check?',
      };
    if (!options.length)
      return {
        text:
          notice +
          'No match in ' +
          user.city +
          ' within ₹' +
          cap +
          (limits.allergens?.length
            ? ' with your ingredient restrictions. Which other dish should I check?'
            : ' and your current filters. Would you like a different dish?'),
      };
    // A model can narrow the search. It cannot choose a cart line for an
    // unnamed craving or replace a dish using words the customer never said.
    const terms = normalizeFood(f.query ?? '').match(/[a-z0-9]+/g) ?? [];
    const requestedWords = new Set(normalizeFood(s).match(/[a-z0-9]+/g) ?? []);
    const matched = new Set(normalizeFood(options[0].name).match(/[a-z0-9]+/g) ?? []);
    const literalPlan = terms.length > 0 && terms.every((w) => requestedWords.has(w) && matched.has(w));
    if (
      (!planned || literalPlan) &&
      !topics &&
      !related &&
      !more &&
      wantsItem &&
      !venueOnly &&
      !usedBackup &&
      !usual &&
      !filtered &&
      !groupDish &&
      !dosaBrowse &&
      !phrase
    )
      return edit(swap ? 'swap' : 'add', options[0].id, count, source?.dish_id);
    return {
      choicesVersion: cart.version,
      offset,
      variety,
      topics,
      search: !venue && !timed && !usual && !swap ? f : undefined,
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
  if (hinglish) {
    memory.hinglish = true;
    memory.text = localize(memory.text);
  }
  memory.limits ??= limits;
  memory.order ??= last.order;
  return { memory, cart, tokens, error };
}
