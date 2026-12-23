// Unique menu words from the v1 dish names, checked by the vocabulary test.
// They can suggest spellings but never availability, prices or eligibility.
export const menuWords = [
  'aloo',
  'bhaji',
  'bhature',
  'bhel',
  'biryani',
  'bowl',
  'brownie',
  'butter',
  'chaat',
  'chettinad',
  'chicken',
  'chikki',
  'chilli',
  'chocolate',
  'chole',
  'coastal',
  'combo',
  'crab',
  'curry',
  'custard',
  'dabeli',
  'dal',
  'dosa',
  'dum',
  'egg',
  'fish',
  'fried',
  'fruit',
  'fry',
  'grilled',
  'gulab',
  'hakka',
  'hyderabadi',
  'idli',
  'jamun',
  'jeera',
  'josh',
  'kadai',
  'kathi',
  'khichdi',
  'kung',
  'large',
  'lemon',
  'makhani',
  'manchurian',
  'masala',
  'medu',
  'millet',
  'mutton',
  'mysore',
  'noodles',
  'paneer',
  'pani',
  'pao',
  'paratha',
  'pav',
  'peanut',
  'prawn',
  'puri',
  'quinoa',
  'rasmalai',
  'rava',
  'regular',
  'rice',
  'rogan',
  'roll',
  'salad',
  'sambar',
  'schezwan',
  'special',
  'sprouts',
  'thali',
  'tikka',
  'upma',
  'vada',
  'veg',
];
const vocabulary = new Set([
  ...menuWords,
  ...'onion plain malai indian chinese north south ghee cheese neer pizza burger pasta samosa paratha dum dosa seafood sandwich shawarma kebab'.split(
    ' ',
  ),
]);
// Never repair safety instructions, numbers, consent, or a missing ingredient
// restriction by guessing. Short words require a known variant.
const variants = new Map(
  Object.entries({
    dos: 'dosa',
    dosae: 'dosa',
    dosai: 'dosa',
    dose: 'dosa',
    dosaah: 'dosa',
    dhosha: 'dosa',
    dosha: 'dosa',
    dosas: 'dosa',
    dhosa: 'dosa',
    dhosas: 'dosa',
    dossas: 'dosa',
    idly: 'idli',
    chily: 'chilli',
    chilly: 'chilli',
    chili: 'chilli',
    panir: 'paneer',
    panneer: 'paneer',
    paner: 'paneer',
    panner: 'paneer',
    noodle: 'noodles',
    noodels: 'noodles',
    sambhar: 'sambar',
    cholebhature: 'chole bhature',
    chillipaneer: 'chilli paneer',
    masaladosa: 'masala dosa',
    hakkanoodles: 'hakka noodles',
    panipuri: 'pani puri',
    pavbhaji: 'pav bhaji',
    biriyaniy: 'biryani',
    hydrabadi: 'hyderabadi',
    rawa: 'rava',
    rave: 'rava',
    bhatoore: 'bhature',
    shezwan: 'schezwan',
    manchoorian: 'manchurian',
  }),
);
const neverGuess =
  /^(?:yes|sure|done|more|does|dont|send|show|love|have|else|less|order|cancel|twice|double|extra|most|chill|please|want|cost|with|none|list|nice|make|skip|some|pick|lose|need|give|then|home|food|dish|only|bread|cake|nuts|milk|dairy|vegan|jain|nut|meat|free|seeds|soya|eggs|nahi|bina|meri|mera|karo|chahiye|dikhao|mujhe)$/;

// Optimal string alignment: insertion, deletion, substitution or adjacent
// transposition. Only compare short dish words, never a whole message.
function distance(a: string, b: string) {
  const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        rows[i - 1][j] + 1,
        row[j - 1] + 1,
        rows[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
    }
    rows.push(row);
  }
  return rows[a.length][b.length];
}

function closest(word: string) {
  if (vocabulary.has(word)) return word;
  if (variants.has(word)) return variants.get(word);
  if (neverGuess.test(word) || word.length < 4 || word.length > 18) return;
  let best = word.length >= 7 ? 2 : 1;
  let matches: string[] = [];
  for (const term of vocabulary) {
    if (term.length < 4 || Math.abs(term.length - word.length) > best) continue;
    if (term[0] !== word[0] && term.slice(0, 2) !== word[1] + word[0]) continue;
    const score = distance(word, term);
    if (score > best) continue;
    if (score < best) {
      matches = [];
      best = score;
    }
    matches.push(term);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function suggestDish(query?: string) {
  if (!query || !/^[a-z]+(?: [a-z]+){0,4}$/.test(query)) return;
  const parts = query.split(' ');
  const corrected = parts.map(closest);
  // No dropping unknown words, so a correctable dish alongside a possible
  // unknown restriction cannot silently turn into an unrestricted search.
  if (corrected.some((word) => !word) || corrected.filter((w, i) => w !== parts[i]).length > 2) return;
  const value = corrected.join(' ');
  if (value !== query) return value;
}
