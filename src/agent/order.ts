import { browsePhrase, refine } from './browse.js';
import { isDosaQuery } from '../food-query.js';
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
  choicesVersion?: number;
  search?: Search;
  switchOffer?: { id: string; count: number; session: string; version: number; expires: number };
  related?: { prompt: string; filters: Search; servings: number };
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
  const s = message.toLowerCase();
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

  async function select(choice: Dish & { servings?: number }): Promise<Memory> {
    if (last.choicesVersion !== cart.version)
      throw new Guidance('Your cart changed since those suggestions. Please search again.');
    const count = choice.servings ?? 1;
    if (cart.restaurant_id && cart.restaurant_id !== choice.restaurant_id) {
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
    return edit('add', choice.id, count);
  }
  async function decide(): Promise<Memory> {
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
    if (yes.test(normalized)) {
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
    const checkout =
      /^(?:please |can you |could you )?(?:review(?: (?:my |the )?(?:cart|order))?|check ?out|proceed to checkout|place (?:the |my |this )?order|order (?:place )?(?:karo|kar do))(?: now)?(?: please)?[.!?।]*$/;
    if (checkout.test(normalized.trim().toLowerCase().replace(/\s+/g, ' '))) {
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
      const clarify = (text: string) => ({ text, choices: list, choicesVersion: last.choicesVersion });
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
    const followUp = shortCount(original);
    if (followUp) {
      const { amount, bare } = followUp;
      if (last.choices?.length) {
        if (!bare) {
          return {
            text: 'Which option would you like ' + amount + ' of?',
            choicesVersion: last.choicesVersion,
            search: last.search,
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
      return select(choice);
    }
    if (input.noModel && /\blight\b/.test(s) && /\b(?:lunch|dinner|breakfast)\b/.test(s)) {
      const prompt = 'Show mild dishes';
      return {
        text: 'The menu does not list calories or portion weights. Would you like mild dishes that fit your restrictions?',
        related: { prompt, servings: 1, filters: { max_spice: 2 } },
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
    const related = last.related?.prompt.toLowerCase() === s ? last.related : undefined;
    const refined =
      !related && !swap && last.choices?.length && last.choicesVersion === cart.version
        ? refine(message, last.search)
        : undefined;
    const phrase =
      input.noModel && !related && !swap && !venue && !refined ? browsePhrase(message) : undefined;
    const count =
      related?.servings ??
      (refined ? last.choices?.[0]?.servings : undefined) ??
      qty ??
      phrase?.servings ??
      source?.quantity ??
      1;
    const remaining =
      Math.min(user.budget, limits.max_total ?? Infinity) - cart.total + (source?.line_total ?? 0);
    if (wantsItem && remaining <= 0)
      throw new Guidance('This exceeds your limit. Which item should I reduce?');
    if (!tools.names.has('search_restaurants')) throw new Guidance('Search is unavailable right now.');
    const menuRequest = /^(?:show(?: me)? )?(?:the )?menu (?:for |at |of )?(r\d{3})[.!?]?$/.exec(s);
    const timed = /^(?:ideas for now|suggest food for now|what should i eat now)[?.!]*$/.test(s);
    const usual = /^(?:my usual|show my usual|order my usual|my past favourites)[?.!]*$/.test(s);
    let notice = '';
    let usedBackup = false;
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
    if (namedDish && !swap && !venue && !related) {
      const conflict = [
        { name: 'egg', pattern: /\beggs?\b/ },
        { name: 'shellfish', pattern: /\b(?:prawns?|shrimp|crab|lobster)\b/ },
        { name: 'dairy', pattern: /\b(?:paneer|milk|butter)\b/ },
      ].find((item) => exclusions.includes(item.name) && item.pattern.test(namedDish));
      if (conflict)
        return {
          text:
            'I can’t offer ' +
            namedDish +
            ' because you avoid ' +
            conflict.name +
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
    if (wantsItem && !swap && !venue) {
      const literal = quickSearch(
        s.replace(
          /^(?:please |can you |could you )?(?:order|add|get me|bring me|i want|i’ll have|i'll have)\s+(?:\d+\s+)?/,
          '',
        ),
      );
      if (literal?.query) f = { ...f, query: literal.query };
    }
    limits = tighten(limits, f.constraints ?? {}, { veg: f.veg === true });
    if (usedBackup) notice = 'Backup search · please choose an option.\n';
    const cap = Math.min(user.budget, limits.max_total ?? Infinity);
    const available = cap - (wantsItem || usual || timed ? cart.total - (source?.line_total ?? 0) : 0);
    const eta = s.match(/(\d+)\s*min(?:ute)?s?\b/);
    const find = (extra: Record<string, string> = {}) =>
      tools.call<Dish[]>('search_restaurants', {
        ...extra,
        ...f,
        constraints: limits,
        ...(cart.restaurant_id && (wantsItem || usual || timed) ? { restaurant_id: cart.restaurant_id } : {}),
        ...(eta ? { max_eta: Math.min(Number(eta[1]), f.max_eta ?? Infinity) } : {}),
        max_price: Math.max(0, Math.min(f.max_price ?? Infinity, Math.floor(available / count))),
      });
    let candidates: Dish[];
    if (usual) {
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
    const options = candidates
      .filter((d) => d.id !== source?.dish_id && (!venue || d.restaurant_name.toLowerCase() === venue))
      .slice(0, 3);
    if (!options.length && venue)
      return {
        text: 'I couldn’t find a match at that restaurant in your city with these filters. Which restaurant should I check instead?',
      };
    // A separate browse action can widen only the dish name. Never select a substitute.
    if (!options.length && f.query && !venue && !swap && !related && !usedBackup) {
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
            ' with your current filters. Try “' +
            prompt +
            '” to search for alternatives.',
          related: {
            prompt,
            servings: count,
            filters: {
              ...f,
              query: alternative,
              ...(eta ? { max_eta: Math.min(Number(eta[1]), f.max_eta ?? Infinity) } : {}),
            },
          },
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
    if (wantsItem && !venueOnly && !usedBackup && !usual && !filtered && !groupDish && !dosaBrowse && !phrase)
      return edit(swap ? 'swap' : 'add', options[0].id, count, source?.dish_id);
    return {
      choicesVersion: cart.version,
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
