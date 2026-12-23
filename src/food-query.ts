// Normalize search text only. Never rewrite a catalogue label, ID or price.
export function normalizeFood(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b(?:briyani|biriyani|biryani|biryaani|biryanee|birani|briyaani)s?\b/g, 'biryani')
    .replace(/\b(?:rave|rawa)(?= (?:onion |masala )*dosas?\b)/g, 'rava')
    .replace(/\bdosas\b/g, 'dosa')
    .replace(/\bmalai (?:takka|tika)\b/g, 'malai tikka');
}

// Recognise common varieties even when absent. Keep every modifier in the
// first MCP query, so an onion dosa can never match a plain masala dosa.
export function isDosaQuery(name: string) {
  return /^(?:(?:mysore|onion|rava|masala|plain|ghee|butter|cheese|set|neer|paper|podi|crispy) ){0,3}dosa$/.test(
    name,
  );
}

function words(text: string) {
  return normalizeFood(text).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

// A food word in a restaurant name does not describe every dish on its menu.
// Complete venue names and cuisine categories remain searchable separately.
export function menuMatch(query: string) {
  const q = normalizeFood(query);
  const terms = words(q);
  const qualified =
    /^(indian|north indian|south indian|indo chinese|indian chinese|chinese|street food|seafood|healthy|desserts) (.+)$/.exec(
      q,
    );
  const remainder = qualified ? words(qualified[2]) : [];
  return (d: { name: string; restaurant_name: string; cuisine: string }) => {
    if (!q) return true;
    if (!terms.length) return false;
    const venue = normalizeFood(d.restaurant_name);
    if (q === venue || (terms.length > 1 && q === venue.replace(/ \d+$/, ''))) return true;
    const cuisine = d.cuisine.toLowerCase();
    if (q === 'indian') return cuisine === 'north indian' || cuisine === 'south indian';
    if (q !== 'biryani' && (q === cuisine || q + 's' === cuisine)) return true;
    const dish = new Set(words(d.name));
    if (qualified) {
      const category = qualified[1].endsWith('chinese') ? 'chinese' : qualified[1];
      const eligible =
        category === 'indian' ? ['north indian', 'south indian'].includes(cuisine) : category === cuisine;
      return eligible && remainder.length > 0 && remainder.every((term) => dish.has(term));
    }
    return terms.every((term) => dish.has(term));
  };
}
