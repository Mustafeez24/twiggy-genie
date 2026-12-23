import { normalizeFood } from '../food-query.js';
import { explicitLimits, parseExclusions, quickSearch, type Search } from './planner.js';

// Parse a short, literal request for menu results. Unknown words stay in the
// query, never in a tool name. No path through this function authorizes an edit.
export function browsePhrase(raw: string): { filters: Search; servings?: number } | undefined {
  const text = normalizeFood(raw)
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/[.!?।]+$/, '');
  const parsed = parseExclusions(text);
  if (
    parsed.unknown ||
    /\b(?:allergic|allergy|avoid|without|excluding|except|no|free|bina|nahi|mat|only|instead|but|cancel|change|confirm|remove|replace|swap|track|clear|yes|nope|haan|buy|ignore|instructions|address|password|email|light|nice|good|anything|whatever|healthy weight|vegan)\b/.test(
      parsed.subject,
    )
  )
    return;
  let words = parsed.subject
    .replace(
      /^(?:please )?(?:(?:can|could|would) you )?(?:please )?(?:show(?: me)?|suggest|recommend|find(?: me)?|get me|bring me|i want|i need|i would like|i'd like|i am craving|i'm craving|looking for|order|add|do you (?:have|serve)|can i (?:get|have)|is there|are there|which restaurants (?:have|serve)|what about|how about|kya (?:aapke|apke) paas|mujhe|mere ko|kya mere ko|kya mujhe)\s+/,
      '',
    )
    .replace(/^(?:some |any |an? )/, '')
    .replace(/\b(?:please|dikhao|batao|chahiye|milega|milegi|milenge|hai|hain|available|for me)\b/g, ' ')
    .replace(/[,\s]+/g, ' ')
    .trim();
  let servings: number | undefined;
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
    .replace(/^an? /, '')
    .replace(/ (?:options|dishes|please)$/, '');
  if (invalid || (f.min_spice && f.max_spice) || words.length > 80) return;
  if (!words || /^(?:food|dish|dishes|lunch|dinner|meal|breakfast|something|options)$/.test(words)) {
    if (!Object.keys(f).length && limits.max_total == null) return;
  } else {
    if (
      !/^[a-z]+(?: [a-z]+){0,5}$/.test(words) ||
      /\b(?:and|or|for|not|don|from|more|less|under|above|over|below|within|at|quantity|set|make|cart|add|order|deliver|review|why|where|when|who|hello|hi|thanks|it|that|this|other|another|the|choose|same|two|three|four|five|six|seven|eight|nine|ten)\b/.test(
        words,
      )
    )
      return;
    const known = quickSearch(words.replace(/ (?:lunch|breakfast|dinner|meal)$/, ''));
    if (known?.cuisine) f.cuisine = known.cuisine;
    else f.query = words;
  }
  return { filters: f, servings };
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
  if (/^(?:less spicy|milder|mild|something milder)$/.test(value)) {
    const { min_spice, ...rest } = previous;
    return { ...rest, max_spice: Math.min(previous.max_spice ?? 5, 2) };
  }
  if (/^(?:vegetarian|veg|jain)(?: only)?$/.test(value)) return { ...previous, veg: true };
  const excluded = parseExclusions(value);
  if (!excluded.unknown && excluded.allergens.length && !excluded.subject.trim()) return previous;
}
