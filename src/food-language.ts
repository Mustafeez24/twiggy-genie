import { menuWords, suggestDish } from './agent/spelling.js';

// These are alternate names for catalogue searches. They never introduce new menu items.
// Run after exclusion parsing so an ingredient restriction cannot become a food name.
const aliases = new Map(
  Object.entries({
    'pav bhajee': 'pav bhaji',
    'pao bhaji': 'pav bhaji',
    'pav baji': 'pav bhaji',
    'pau bhaji': 'pav bhaji',
    'paav bhaaji': 'pav bhaji',
    'paav bhaji': 'pav bhaji',
    'pav bhaaji': 'pav bhaji',
    'vada pao': 'vada pav',
    'vada paav': 'vada pav',
    'vada pavs': 'vada pav',
    'wada pav': 'vada pav',
    'wada pao': 'vada pav',
    'gol gappe': 'pani puri',
    golgappa: 'pani puri',
    golgappe: 'pani puri',
    'gol gappa': 'pani puri',
    'pani poori': 'pani puri',
    'paani puri': 'pani puri',
    'bhel poori': 'bhel puri',
    bhelpuri: 'bhel puri',
    'chhole bhature': 'chole bhature',
    'chole bhatura': 'chole bhature',
    'chola bhatura': 'chole bhature',
    'dal makhni': 'dal makhani',
    'daal makhani': 'dal makhani',
    'alu paratha': 'aloo paratha',
    'aloo parantha': 'aloo paratha',
    'kadhai paneer': 'kadai paneer',
    'karahi paneer': 'kadai paneer',
    'paneer chilli': 'chilli paneer',
    'paneer chilly': 'chilli paneer',
    'paneer chili': 'chilli paneer',
    'kung pow chicken': 'kung pao chicken',
    'szechuan fried rice': 'schezwan fried rice',
    'sichuan fried rice': 'schezwan fried rice',
    'schezuan fried rice': 'schezwan fried rice',
    friedrice: 'fried rice',
    'manchurian veg': 'veg manchurian',
    'hakha noodles': 'hakka noodles',
    'ras malai': 'rasmalai',
    'gulab jamuns': 'gulab jamun',
    'gulab jamoon': 'gulab jamun',
    gulabjamun: 'gulab jamun',
    'chocolate brownies': 'chocolate brownie',
    'masala do se': 'masala dosa',
    'masala dose': 'masala dosa',
    'masala dosai': 'masala dosa',
    'mysuru masala dosa': 'mysore masala dosa',
    'medhu vada': 'medu vada',
    'medu vadai': 'medu vada',
    'idli sambhar': 'idli sambar',
    'idli sambaar': 'idli sambar',
    idlis: 'idli',
    'masala do sa': 'masala dosa',
    'masala dhosa': 'masala dosa',
    'paav baji': 'pav bhaji',
    'pav bhajji': 'pav bhaji',
    'pao baji': 'pav bhaji',
    'pav bhaggi': 'pav bhaji',
    'veg friedrice': 'veg fried rice',
    'fried rice veg': 'veg fried rice',
    'hakka noodle': 'hakka noodles',
    'veg hakka noodle': 'veg hakka noodles',
    'szechwan fried rice': 'schezwan fried rice',
    'schezwan rice': 'schezwan fried rice',
    'hakka nudles': 'hakka noodles',
    'bhel poori chaat': 'bhel puri',
    'north indian food': 'north indian',
    'south indian food': 'south indian',
    'chinese food': 'chinese',
    'chinese cuisine': 'chinese',
    'indo chinese cuisine': 'chinese',
    'indian chinese cuisine': 'chinese',
    'south indian cuisine': 'south indian',
    'north indian cuisine': 'north indian',
    'sea food': 'seafood',
    'indo chinese': 'chinese',
    'indian chinese': 'chinese',
    'indo chinese food': 'chinese',
    'indian chinese food': 'chinese',
    'indian food': 'indian',
    'indian cuisine': 'indian',
    'desi food': 'indian',
    sweets: 'desserts',
    'street snacks': 'street food',
  }),
);

export function foodName(name: string) {
  const size = name.match(/ (?:large|regular|combo|special)$/)?.[0] ?? '';
  const base = name.slice(0, name.length - size.length);
  return (aliases.get(base) ?? base) + size;
}

const foodWords = new Set([
  ...menuWords,
  ...Array.from(aliases.keys()).flatMap((name) => name.split(' ')),
  ...'indian chinese food dish dishes healthy seafood dessert desserts meal lunch breakfast dinner spicy'.split(
    ' ',
  ),
]);

// UI convenience only. The MCP client independently forbids writes during auto-send.
export function automaticFoodSearch(raw: string) {
  const s = raw.toLowerCase().trim().replace(/\s+/g, ' ');
  if (!s || s.length > 1200 || /[<>@/:=]|https?|bearer|password|api[_ -]?key|\d{7}/i.test(s)) return false;
  if (
    /\b(?:yes|nope|haan|han|yep|confirm|approve|ok|okay|cancel|switch|replace|swap|add|remove|order|buy|checkout|cart|place|delete|clear|set|make|change|quantity|increase|decrease|double|triple|halve|take|choose|pick|select|first|second|third|pehla|dusra|teesra|kar do|kardo|ignore|instructions)\b|हाँ|हां|नहीं/.test(
      s,
    )
  )
    return false;
  if (/^(?:no|nahi|nahin|stop|don['’]t|do not)\b/.test(s)) return false;
  return (
    /\b(?:show|find|suggest|recommend|compare|dikhao|milega|chahiye|khane|can i get|do you have)\b/.test(s) ||
    s.split(/[^a-z]+/).some((word) => foodWords.has(word)) ||
    !!suggestDish(s.replace(/[.!?]+$/, ''))
  );
}
