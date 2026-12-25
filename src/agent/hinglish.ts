import { isDosaQuery, normalizeFood } from '../food-query.js';
import type { Search } from './planner.js';

// Exact whole utterances only. Never classify an affirmative prefix as consent.
export function command(raw: string) {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!।]+$/, '');
  // An explicit yes may approve a current review. Never accept a question,
  // a mixed edit or a standalone request to place an order as an approval.
  if (/^yes,? (?:please )?(?:place|confirm) (?:my |this |the |that )?order(?: please)?$/.test(text))
    return 'yes';
  if (/^(?:haan|han|हाँ|हां)(?:,? (?:ji|confirm(?: kar do| karo)?|order confirm karo|कन्फर्म करो))?$/.test(text))
    return 'yes';
  if (/^(?:haan,? )?(?:dobara|phir se) confirm(?: karo| kar do)?$/.test(text)) return 'yes again';
  if (/^(?:nahi|nahin|nhi|नहीं|mat karo|rehne do|cancel kar do)$/.test(text)) return 'no';
  if (/^(?:cart|order) (?:dikhao|review karo)$/.test(text)) return 'review order';
  if (/^(?:mera )?order (?:track karo|kahan hai|kaha hai)$/.test(text)) return 'track order';
  // Match the whole command. Never turn an ordinal in a question, a
  // refusal or an unqualified number after a preview into a selection.
  const selection =
    /^(?:please |haan,? )?(?:the )?(?:option )?(pehla|pahla|pehli|pehle|dusra|doosra|dusri|doosri|teesra|tisra|teesri|first|second|third|1st|2nd|3rd|one|two|three|[123])(?: option| wala| wali| vala| vali)?(?: (?:ko )?(?:add|select|choose)(?: karo| kar do| kardo)?)?(?: please)?$/.exec(
      text,
    );
  if (selection && !/^(?:one|two|three|[123])$/.test(text)) {
    const ordinal = selection[1];
    const number = /^(?:p|first|one|1)/.test(ordinal) ? 1 : /^(?:d|second|two|2)/.test(ordinal) ? 2 : 3;
    return 'add option ' + number;
  }
  const change =
    /^(?:(?:haan|nahi)[, ]+(?:lekin |par |but )?)?(?:isko |quantity )?(ek|do|teen|chaar|[0-9]{1,2}) (?:kar do|kardo|karo|chahiye)$/.exec(
      text,
    );
  if (change) return 'make it ' + (words[change[1]] ?? change[1]);
  if (/^(?:isko |yeh |ye )?kam (?:teekha|tikha|spicy)(?: chahiye| karo| kar do)?$/.test(text))
    return 'swap it for something milder';
  return raw;
}
export function mixed(raw: string) {
  return /\b(?:jaise|jese|kuchh?|dikha sakt[aei]|khane ko|khaane ko|chahiye|chahie|dikhao|batao|andar|nahi|nahin|nhi|wala|wali|teekha|tikha|bhai|rupaye|rupay|haan|karo|kar do|kardo|pahla|pehla|dusra|teesra|bina|bagh?(?:ai|e)r|moongfali|shakahari)\b|[ऀ-ॿ]/i.test(
    raw,
  );
}
const words: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
};
const labels: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  moongfali: 'peanut',
  mungfali: 'peanut',
  moongphali: 'peanut',
  mungphali: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  anda: 'egg',
  ande: 'egg',
  egg: 'egg',
  eggs: 'egg',
  doodh: 'dairy',
  milk: 'dairy',
  dairy: 'dairy',
  soy: 'soy',
  soya: 'soy',
  gluten: 'gluten',
  shellfish: 'shellfish',
  kaju: 'tree nuts',
  badam: 'tree nuts',
  nuts: 'nuts',
};
export function mixedSearch(raw: string): { message: string; filters?: Search; unclear?: boolean } {
  let text = normalizeFood(raw)
    .replace(/\bmasala do se(?= (?:dikhao|chahiye|batao)\b)/g, 'masala dosa')
    .replace(/(\d),(?=\d{3})/g, '$1')
    // Keep both word orders on the same list/unknown-ingredient path.
    // "peanuts ke bagair" -> "peanuts nahi", "bagair peanuts ke" -> "bina peanuts ke".
    .replace(/\bke (?:bagh?(?:ai|e)r|bina)\b/g, 'nahi')
    .replace(/\bbagh?(?:ai|e)r\b/g, 'bina')
    .replace(/\b(?:nahi|nahin|nhi) (?:hona|hone|honi) (?:chahiye|chahie)\b/g, 'nahi')
    .replace(
      /\b([a-z]+),\s*(?=[a-z]+(?:(?:,\s*| (?:aur|and|ya|or) )[a-z]+)* (?:nahi|nahin|nhi|mat daalo)\b)/g,
      (s, item) => (Object.hasOwn(labels, item) ? item + ' aur ' : s),
    )
    .replace(/[,.!?।]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b(ek|do|teen|chaar|char|paanch|panch|chhe|saat|aath|nau|das) (?:sau|so)\b/g, (_, n) =>
      String(words[n] * 100),
    )
    .replace(/\b(?:teekha|tikha|teekhi|tikhi)\b/g, 'spicy')
    .replace(/\bshakahari\b/g, 'veg')
    .replace(/(\d+)\s*(?:minutes?|mins?)\s*(?:ke andar|mein|me)\b/g, 'within $1 minutes')
    .replace(
      /(?:₹\s*)?(\d+)\s*(?:rupay[ae]?|rupees?|rs\.?)?\s*(?:ke andar|se kam|ke neeche|ke niche|tak)\b/g,
      (s, n) => (s.endsWith('tak') ? 'up to ' : 'under ') + n,
    );
  let unclear = false;
  const avoid = (ingredient: string) => {
    const label = labels[ingredient];
    if (!Object.hasOwn(labels, ingredient)) {
      unclear = true;
      return 'unknown';
    }
    return 'without ' + label;
  };
  // Bind the exclusion to every item in a list, including an unknown ingredient.
  const list = (items: string) =>
    items
      .split(/ (?:aur|and|ya|or) /)
      .map(avoid)
      .join(' ');
  text = text
    .replace(/\b(?:bina|without|no|avoid) ([a-z]+(?: (?:aur|and|ya|or) [a-z]+)*)(?: ke)?\b/g, (_, items) =>
      list(items),
    )
    .replace(
      /\b([a-z]+(?: (?:aur|and|ya|or) [a-z]+)*) (?:nahi|nahin|nhi|mat daalo)(?: chahiye| daalna)?\b/g,
      (_, items) => list(items),
    );
  if (/\b(?:nahi|nahin|nhi|mat|bina|allergy|allergic|except|free)\b/.test(text)) unclear = true;
  if (unclear) return { message: text, unclear };
  const food = text
    .replace(/\b(?:under|below|up to|within)\s*₹?\s*\d+\b/g, ' ')
    .replace(/\b\d+\s*(?:minutes?|mins?)\b/g, ' ')
    .replace(/\bwithout (?:tree nuts|[a-z]+)\b/g, ' ')
    .replace(
      /\b(?:bhai|mujhe|mera|kuchh?|thoda|please|veg|vegetarian|jain|spicy|khana|khaana|food|meal|dikhao|batao|chahiye|chahie|suggest|karo|aur|show|me|in|something)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const spicy = /\bspicy\b/.test(text);
  const broad = !food && (/\b(?:veg|vegetarian|jain|under|up to)\b/.test(text) || spicy);
  const known =
    isDosaQuery(food) ||
    /^(?:(?:chicken |veg |paneer |egg |mutton )?biryani|(?:chicken |paneer )?malai tikka|rice|chicken|idli|pizza|burger|chole bhature|chilli paneer|pav bhaji|pani puri|hakka noodles|paneer)$/.test(
      food,
    );
  return {
    message: text,
    filters:
      broad || known ? { ...(food ? { query: food } : {}), ...(spicy ? { min_spice: 3 } : {}) } : undefined,
  };
}

// Retain the exact priced lines. Only controller-authored phrases are localized.
export function localize(text: string) {
  return text
    .replace('Which option would you like?', 'कौन सा option चाहिए?')
    .replace('Review your simulated order', 'अपना simulated order चेक करें')
    .replace(
      'Valid for five minutes. Reply “yes” to confirm or “no” to decline.',
      'पाँच मिनट के अंदर “haan” या “nahi” लिखें।',
    )
    .replace('You’ll need to confirm twice.', 'दो बार confirmation चाहिए।')
    .replace('No order placed. Your cart is unchanged.', 'Order नहीं हुआ। आपका cart वैसा ही है।')
    .replace('Which cart item should I change?', 'Cart में कौन सा item बदलना है?')
    .replace('Your cart is empty. Which dish would you like?', 'Cart खाली है। कौन सी dish चाहिए?')
    .replace(
      /^Cart would total ₹(\d+), above your ₹(\d+) limit\..*$/,
      'Cart ₹$1 का हो जाएगा। आपकी limit ₹$2 है। Cart नहीं बदला।',
    )
    .replace(
      /^Simulated order (TG-[A-F0-9]{8}) placed\..*$/,
      'Simulated order $1 place हो गया। Status के लिए “track order” लिखें।',
    );
}
