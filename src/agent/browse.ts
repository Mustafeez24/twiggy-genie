import { foodName } from '../food-language.js';
import { normalizeFood } from '../food-query.js';
import { Guidance, explicitLimits, parseExclusions, quickSearch, type Search } from './planner.js';

// Strip request framing only in a read-only search. Preserve dish modifiers,
// exclusions and numbers. An open-ended alternative is not a second named dish.
function conversationalSubject(text: string) {
  return text
    .replace(
      /^(?:please )?what(?: else)? (?:can you|you can) (?:give me|offer(?: me)?|suggest(?: me)?|recommend(?: me)?|show me)\b[ ,]*/,
      '',
    )
    .replace(/^what(?: else)? can i (?:get|have|eat|try)\b[ ,]*/, '')
    .replace(/^(?:kya )?(?:aapke|apke|aap ke) (?:paas|pas|pass)\b[ ,]*/, '')
    .replace(/^(?:kya )?(?:aap )?(?:kuchh? )?(?:dikha|bata) sakt[aei](?: hai[n]?| ho)?(?: kya)?\b[ ,]*/, '')
    .replace(/^(?:kuchh? )?(?:khaane|khane) (?:ko|ke liye) (?:milega|milegi|hai)\b[ ,]*/, '')
    .replace(/(?:[, ]+ya kuchh? (?:aur|or)|[, ]+or something else)$/, '')
    .replace(/^(?:kuchh? )?(?:jaise|jese|jaisa)[, ]+/, '')
    .trim();
}

// Parse a short, literal request for menu results. Unknown words stay in the
// query, never in a tool name. No path through this function authorizes an edit.
export type Topic = { query: string } | { cuisine: string };
type Phrase = { filters: Search; servings?: number; conversational?: boolean; topics?: Topic[] };

function topic(name: string): Topic | undefined {
  const clean = foodName(
    name
      .trim()
      .replace(/^(?:also )?(?:like )?(?:some |something |a |an |all (?:the )?|both )?/, '')
      .replace(/ (?:dishes|options|items?)$/, '')
      .replace(/\bfoods$/, 'food')
      .trim(),
  );
  if (!/^[a-z]+(?: [a-z]+){0,5}$/.test(clean) || clean.length > 80) return;
  if (
    /\b(?:and|or|ya|aur|for|not|don|from|more|less|under|above|over|below|within|at|quantity|set|make|cart|add|order|deliver|review|why|where|when|who|hello|hi|thanks|it|that|this|other|another|the|choose|same|one|two|three|four|five|six|seven|eight|nine|ten|show|instead|allergies|except|exclude|confirm|only|never|without)\b/.test(
      clean,
    )
  )
    return;
  const known = quickSearch(clean.replace(/ (?:lunch|breakfast|dinner|meal)$/, ''));
  return known?.cuisine ? { cuisine: known.cuisine } : { query: clean };
}

export function browsePhrase(raw: string, allowLists = false): Phrase | undefined {
  const text = normalizeFood(raw)
    .replace(/\((regular|special|large|combo|coastal)\)/g, '$1')
    .replace(/\b(indo|indian|north|south)-(chinese|indian)\b/g, '$1 $2')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/[.!?।]+$/, '')
    .replace(/\b(?:pls|plz|plzz)\b/g, 'please')
    .replace(/^(?:(?:hey|hi|hello)(?: genie)?|genie|bhai)[, ]+/, '')
    .replace(/^(?:can|could|may) i (?:please )?(?:order|get|have|see|try|find) /, 'show ')
    .replace(
      /^(?:i(?:'d| would) (?:love|like)(?: to (?:get|have|eat|order|try))?|i(?:'m| am) (?:looking for|in the mood for|craving)|i feel like(?: having| eating)?|how about some|do (?:you|u) (?:guys )?(?:sell|have|serve)|have you got|can u show(?: me)?|i wanna (?:have|eat|order)|let me see|what about some) /,
      'show ',
    )
    .replace(
      /^(?:search (?:for )?|can you (?:please )?get me |is there any |i want to (?:order|have|eat) |i am hungry for )/,
      'show ',
    )
    .replace(/\b(?:available|on the menu|near me|right now|for me|around here|today|pls|please)[ ,]*$/, '')
    .replace(
      /\b(?:mujhe|mujko|mujhko|mereko|zara|bhai|dikha do|dikhaoge|dikhana|chahie|khaana hai|khana hai)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const parsed = parseExclusions(text);
  if (
    parsed.unknown ||
    /\b(?:allergic|allergy|avoid|without|excluding|except|no|free|bina|nahi|mat|only|instead|but|cancel|change|confirm|remove|replace|swap|track|clear|yes|nope|haan|buy|ignore|instructions|address|password|email|light|nice|good|anything|whatever|healthy weight|vegan)\b/.test(
      parsed.subject,
    )
  )
    return;
  const request = parsed.subject
    .trim()
    .replace(/[?!।]+(?=\s)/g, ' ')
    .replace(/\s+/g, ' ');
  const subject = conversationalSubject(request);
  let words = subject
    .replace(
      /^(?:please )?(?:(?:can|could|would) you )?(?:please )?(?:show(?: me)?|suggest(?: me)?|recommend(?: me)?|find(?: me)?|get me|bring me|i want|i need|i would like|i'd like|i am craving|i'm craving|looking for|order|add|do you (?:have|serve)|can i (?:get|have)|is there|are there|which restaurants (?:have|serve)|what about|how about|mujhe|mere ko|kya mere ko|kya mujhe)[, ]+/,
      '',
    )
    .replace(/^(?:what (?:do )?(?:you|u) have (?:in |for )?|show me some |can i see |i'd like to try )/, '')
    .replace(
      /^(?:compare |list |browse |what about |give me |i would love |i feel like |get me |something from )/,
      '',
    )
    .replace(/^[, ]+/, '')
    .replace(/^(?:something )?like[, ]+/, '')
    .replace(/^(?:some |any |an? |both |all (?:the )?)/, '')
    .replace(/^(?:a |an )?(?:plate|serving|portion) of /, '')
    .replace(/^(?:do you have|show|find) /, '')
    .replace(
      /^(?:one|two|three|four|five|six|seven|eight|nine|ten) /,
      (n) =>
        String('zero one two three four five six seven eight nine ten'.split(' ').indexOf(n.trim())) + ' ',
    )
    .replace(
      /\b(?:kuchh?|please|dikhao|batao|chahiye|milega|milegi|milenge|hai|hain|available|for me)\b/g,
      ' ',
    )
    .replace(allowLists ? /\s+/g : /[,\s]+/g, ' ')
    .trim();
  let servings: number | undefined;
  const party =
    / for ([1-9]|1\d|20|one|two|three|four|five|six|seven|eight|nine|ten)(?: people| persons?)?$/.exec(words);
  if (party && !/^\d+ /.test(words)) {
    servings =
      Number(party[1]) ||
      'zero one two three four five six seven eight nine ten'.split(' ').indexOf(party[1]);
    words = words.slice(0, party.index);
  }
  words = words.replace(/^([1-9]|1\d|20) (?:plates? of |portions? of )?/, (_, n) => {
    servings = Number(n);
    return '';
  });
  let invalid = false;
  const f: Search = {};
  words = words
    .replace(
      /\b(?:rated|rating)(?: of| at least)? ([0-5](?:\.\d)?)(?:\+| or (?:above|higher))?(?: stars?)?(?=\s|$)/g,
      (_, n) => {
        if (f.min_rating != null || Number(n) > 5) invalid = true;
        f.min_rating = Number(n);
        return ' ';
      },
    )
    .replace(
      /\b(?:that )?(?:arrives? |delivered )?(?:in|within|under) (\d{1,3}) (?:min|mins|minutes)\b/g,
      (m, n) => {
        const value = Number(n) - (m.startsWith('under ') ? 1 : 0);
        if (value < 1 || f.max_eta != null) invalid = true;
        f.max_eta = value;
        return ' ';
      },
    );
  const limits = explicitLimits(words);
  words = words
    .replace(
      /\b(?:under|below|less than|within|up to|at most|budget(?: of)?|max(?:imum)?) *(?:₹|rs\.?|inr)? *\d{1,6}(?: rupees)?\b/g,
      ' ',
    )
    .replace(/\b(?:non[ -]?veg(?:etarian)?|vegetarian|veg|jain|spicy|mild)\b/g, (m) => {
      if (m === 'spicy') f.min_spice = 3;
      else if (m === 'mild') f.max_spice = 2;
      else {
        const veg = !m.startsWith('non');
        if (f.veg != null && f.veg !== veg) invalid = true;
        f.veg = veg;
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:^and | and$)/g, '')
    .replace(/^(?:suggest|recommend)(?: me)? (?:some )?/, '')
    .replace(/^an? /, '')
    .replace(/ (?:options|dishes|items?|please)$/, '')
    .replace(/ (?:dikha|bata) sakt[aei](?: ho)?(?: kya)?$/, '');
  if (invalid || (f.min_spice && f.max_spice) || words.length > 260) return;
  // Split only after extracting allergies, diet, budget, heat, rating and ETA.
  // A conjunct in "no milk and eggs" must never be interpreted as an entrée.
  if (allowLists) {
    words = words
      .replace(/^[, ]+|[, ]+$/g, '')
      .replace(/[, ]+(?:and|aur)$/, '')
      .trim();
    const parts = words.split(/\s*(?:,\s*(?:(?:and|or|aur|ya) )?|[&+]|\b(?:and|or|aur|ya|plus)\b)\s*/);
    if (parts.length > 1) {
      if (parts.length > 3)
        throw new Guidance('I can compare up to three dishes at once. Which three should I show?');
      if (servings)
        throw new Guidance('Please compare the dishes first, then choose a quantity for each option.');
      const topics: Topic[] = [];
      for (const part of parts) {
        const item = topic(part);
        if (!item || /^(?:food|meal|something|please|nothing|options)$/.test(part)) return;
        topics.push(item);
      }
      return { filters: f, topics, conversational: true };
    }
  }
  const recommendation =
    (subject !== request && /^(?:foods?|dishes|meals?|something)$/.test(words)) ||
    /^(?:(?:can|could|would) you )?(?:please )?(?:suggest|recommend)\b/.test(request) ||
    /\b(?:all (?:the )?|show (?:me )?(?:some )?)(?:foods?|dishes|items|options|meals)\b/.test(request);
  if (/^(?:foods|items|meals)$/.test(words)) words = 'food';
  if (!words || /^(?:food|dish|dishes|lunch|dinner|meal|breakfast|something|options)$/.test(words)) {
    if (!Object.keys(f).length && limits.max_total == null && !(recommendation && words)) return;
  } else {
    const item = topic(words);
    if (!item) return;
    Object.assign(f, item);
  }
  const conversational = subject !== request || recommendation || /\blike\b/.test(request);
  return {
    filters: f,
    servings,
    conversational: conversational || f.query === 'indian' || /\bindo[ -]chinese\b/.test(request),
  };
}

// Only refine the immediately preceding search. Never use an old list to
// select a cart item and never use refinements to widen a previous limit.
export function refine(raw: string, previous?: Search): Search | undefined {
  if (!previous) return;
  const value = normalizeFood(raw)
    .replace(/[.!?]+$/, '')
    .replace(/^(?:only |show me )/, '');
  const time = /^(?:in|within|under) (\d{1,3}) (?:minutes|mins|min)$/.exec(value);
  if (time) {
    const eta = Number(time[1]) - (value.startsWith('under ') ? 1 : 0);
    if (eta > 0) return { ...previous, max_eta: Math.min(eta, previous.max_eta ?? Infinity) };
  }
  if (/^(?:under|below|within|up to) *₹? *\d{1,6}(?: rupees)?$/.test(value)) return previous;
  if (/^(?:more spicy|spicier|spicy|something spicier)$/.test(value)) {
    const { max_spice, ...rest } = previous;
    return { ...rest, min_spice: Math.max(previous.min_spice ?? 0, 3) };
  }
  if (/^(?:less spicy|milder|mild|something milder)$/.test(value)) {
    const { min_spice, ...rest } = previous;
    return { ...rest, max_spice: Math.min(previous.max_spice ?? 5, 2) };
  }
  if (/^(?:vegetarian|veg|jain)(?: only)?$/.test(value)) return { ...previous, veg: true };
  const excluded = parseExclusions(value);
  if (!excluded.unknown && excluded.allergens.length && !excluded.subject.trim()) return previous;
}
