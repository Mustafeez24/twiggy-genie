// Normalize search text only. Never rewrite a catalogue label, ID or price.
export function normalizeFood(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b(?:briyani|biriyani|biryani|biryaani|biryanee|birani|briyaani)s?\b/g, 'biryani')
    .replace(/\bmalai (?:takka|tika)\b/g, 'malai tikka');
}

function words(text: string) {
  return normalizeFood(text).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

// A food word in a restaurant name does not describe every dish on its menu.
// Complete venue names and cuisine categories remain searchable separately.
export function menuMatch(query: string) {
  const q = normalizeFood(query);
  const terms = words(q);
  return (d: { name: string; restaurant_name: string; cuisine: string }) => {
    if (!q) return true;
    if (!terms.length) return false;
    const venue = normalizeFood(d.restaurant_name);
    if (q === venue || (terms.length > 1 && q === venue.replace(/ \d+$/, ''))) return true;
    const cuisine = d.cuisine.toLowerCase();
    if (q !== 'biryani' && (q === cuisine || q + 's' === cuisine)) return true;
    const dish = new Set(words(d.name));
    return terms.every((term) => dish.has(term));
  };
}
