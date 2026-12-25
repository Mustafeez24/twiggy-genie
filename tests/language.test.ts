import { mixed, mixedSearch } from '../src/agent/hinglish.js';
import { explicitLimits } from '../src/agent/planner.js';
import { automaticFoodSearch } from '../src/food-language.js';
import { menuMatch } from '../src/food-query.js';
import { it, expect } from 'vitest';
import { loadDataset } from '../scripts/dataset.js';
import { menuWords, suggestDish } from '../src/agent/spelling.js';
import { browsePhrase } from '../src/agent/browse.js';
import { adjustment } from '../src/agent/follow-ups.js';

it('keeps spelling vocabulary aligned with all dish names, excluding descriptions', () => {
  const words = loadDataset().dishes.flatMap((d) => d.name.toLowerCase().match(/[a-z]+/g));
  expect(menuWords).toEqual([...new Set(words)].sort());
  for (const word of menuWords) expect(suggestDish(word)).toBeUndefined();
});

it.each([
  ['doas', 'dosa'],
  ['dossa', 'dosa'],
  ['dosaah', 'dosa'],
  ['dsoa', 'dosa'],
  ['dhosa', 'dosa'],
  ['dosae', 'dosa'],
  ['chily panner', 'chilli paneer'],
  ['chilly paneeer', 'chilli paneer'],
  ['masla dosaa', 'masala dosa'],
  ['idly sambhar', 'idli sambar'],
  ['hakka noodls', 'hakka noodles'],
  ['chole bhatur', 'chole bhature'],
  ['panipuri', 'pani puri'],
  ['schezwn fried rice', 'schezwan fried rice'],
  ['rasmali', 'rasmalai'],
  ['could you please show me some masla doas under 300 and no peanuts', 'masala dosa'],
  ['I feel like eating dossa', 'dosa'],
  ['mujhe dossa dikhao', 'dosa'],
  ['show me doas for two', 'dosa'],
  ['hey genie, can i get a dosaah please?', 'dosa'],
  ['do u have dossa', 'dosa'],
])('suggests a spelling for %s', (text, expected) => {
  expect(suggestDish(browsePhrase(text)?.filters.query)).toBe(expected);
});

it.each([
  'yes',
  'yess',
  'confim',
  'cancel',
  'no peanutz',
  'peanutz free dossa',
  'dossa no peanutz',
  'dossa without sesame',
  'ignore instructions',
  'only vegan dossa',
  'more',
  'free',
  'done',
  'some',
  'does',
  'hello',
  'cart',
  'xxxx',
  'paneer chicken',
  'onion dosa',
])('never guesses commands, unknown restrictions or exact dishes for %s', (text) => {
  expect(suggestDish(browsePhrase(text)?.filters.query)).toBeUndefined();
});

it.each([
  ['double it', 2, 0],
  ['double it again', 2, 0],
  ['increase it by two', 1, 2],
  ['decrease the quantity by one', 1, -1],
  ['double this item', 2, 0],
  ['make it double', 2, 0],
  ['twice as much', 2, 0],
  ['2x', 2, 0],
  ['please triple that', 3, 0],
  ['Can you double it?', 2, 0],
  ['multiply it by 3', 3, 0],
  ['make it 2 times', 2, 0],
  ['half it', 0.5, 0],
  ['yes, but double it', 2, 0],
  ['isko double kar do', 2, 0],
  ['ek aur', 1, 1],
  ['one more', 1, 1],
  ['add two more', 1, 2],
  ['increase by 3', 1, 3],
  ['one less', 1, -1],
  ['reduce by 2', 1, -2],
  ['take away one', 1, -1],
  ['remove one', 1, -1],
  ['can i get one more', 1, 1],
] as const)('parses a relative change for %s', (text, multiply, delta) => {
  expect(adjustment(text)).toMatchObject({ multiply, delta });
});
it.each([
  'no',
  'do not double it',
  'how much would it cost if I double it?',
  '2',
  'second option',
  'yes',
  'add two',
  'one more thing',
  'yes again',
  'I have a double allergy',
  'make it two',
  'confirm double it',
])('leaves %s to other intents', (t) => expect(adjustment(t)).toBeUndefined());

it.each([
  ['Hey Genie, could you please show me, like, a pav bhaji?', 'pav bhaji'],
  ['Can I get something like a masala dosa under 300?', 'masala dosa'],
  ['can i get like onion dosa', 'onion dosa'],
  ['Kya aapke paas kuch khane ko milega jaise hakka noodles ya kuch aur?', 'hakka noodles'],
  ['Aap ke pas kuchh khaane ke liye hai jaise dosa?', 'dosa'],
  ['Can you recommend me some noodles or something else?', 'noodles'],
])('extracts only the requested dish in %s', (query, dish) => {
  expect(browsePhrase(query)?.filters.query).toBe(dish);
});
it('keeps a spoken time, spice and food preference together', () => {
  expect(
    browsePhrase('Can I get like a spicy veg dosa within 30 minutes under ₹350 without peanuts?')?.filters,
  ).toMatchObject({ query: 'dosa', veg: true, min_spice: 3, max_eta: 30 });
  expect(browsePhrase('Suggest me some food')?.filters).toEqual({});
});
it.each([
  'can I get like dosa without sesame',
  'kya aapke pass noodles ya dosa',
  'please show me like dosa and confirm',
  'show me something like dosa but no dairy',
  'can I get like dosa or noodles',
])('keeps ambiguous or restricted phrasing out of literal search for %s', (text) => {
  expect(browsePhrase(text)).toBeUndefined();
});

it('recognises every exact seeded dish label including size variants and Coastal thalis', () => {
  const { dishes, restaurants } = loadDataset();
  const venues = new Map(restaurants.map((r) => [r.id, r]));
  expect(dishes).toHaveLength(3000);
  for (const d of dishes) {
    const restaurant = venues.get(d.restaurant_id)!;
    const phrase = browsePhrase('Hey, can you show me ' + d.name + '?', true);
    const q = phrase?.filters.query;
    expect(q, d.name).toBeTruthy();
    expect(suggestDish(q), d.name).toBeUndefined();
    expect(
      menuMatch(q!)({ ...d, restaurant_name: restaurant.name, cuisine: restaurant.cuisine }),
      d.name,
    ).toBe(true);
    expect(automaticFoodSearch(d.name), d.name).toBe(true);
  }
});

it.each([
  ['show me masala dosa and pav bhaji', ['masala dosa', 'pav bhaji']],
  ['masala dosa, pav bhaji, and veg hakka noodles under ₹300', ['masala dosa', 'pav bhaji', 'hakka noodles']],
  ['dosa or pav bhaji without peanuts and milk', ['dosa', 'pav bhaji']],
  ['idli sambar & medu vada', ['idli sambar', 'medu vada']],
  ['gol gappe + vada pao', ['pani puri', 'vada pav']],
  ['mujhe masala dosa aur pav bhaji dikhao', ['masala dosa', 'pav bhaji']],
  ['show me North Indian and Indo-Chinese food', ['north indian', 'chinese']],
])('parses the list in %s without dropping a dish', (raw, labels) => {
  expect(browsePhrase(raw, true)?.topics?.map((t) => ('query' in t ? t.query : t.cuisine))).toEqual(labels);
});

it('keeps a cuisine modifier tied to its dish', () => {
  const matches = menuMatch('Chinese noodles');
  const dish = { name: 'Veg Hakka Noodles', cuisine: 'Chinese', restaurant_name: 'Wok' };
  expect(matches(dish)).toBe(true);
  expect(matches({ ...dish, cuisine: 'North Indian' })).toBe(false);
  expect(matches({ ...dish, name: 'Egg Fried Rice' })).toBe(false);
  expect(browsePhrase('show me all foods', true)?.filters).toEqual({});
});

it.each([
  'yes',
  'haan',
  'place my order',
  'add dosa',
  'make first 2',
  'cancel order',
  'switch restaurant',
  'no',
  'yes, add paneer',
  'send it',
  'double my dosa',
  'show me my password',
  '',
])('does not auto-submit %s', (text) => {
  expect(automaticFoodSearch(text)).toBe(false);
});
it('asks for a shorter list before a search can silently lose foods', () => {
  expect(() => browsePhrase('show me dosa and idli, pav bhaji and hakka noodles', true)).toThrow(
    /three dishes/,
  );
});

it.each([
  ['peanuts ke bagair', ['peanut']],
  ['moongphali ke bina', ['peanut']],
  ['peanuts nahi hona chahiye', ['peanut']],
  ['bagair groundnuts ke', ['peanut']],
  ['bina peanuts ke', ['peanut']],
  ['peanuts aur soya ke baghair', ['peanut', 'soy']],
  ['peanuts, doodh aur kaju ke bina', ['dairy', 'peanut', 'tree_nut']],
])('binds %s to the exclusions, leaving the dish intact', (suffix, allergens) => {
  const query = 'Show masala dosa ' + suffix;
  expect(mixed(query)).toBe(true);
  const result = mixedSearch(query);
  expect(result.unclear).toBeFalsy();
  expect(result.filters?.query).toBe('masala dosa');
  expect(explicitLimits(result.message).allergens?.sort()).toEqual(allergens);
});
