// Relative changes use the latest cart quantity. A number on its own still
// follows the list-selection / set-quantity rules in the controller.
export type Adjustment = { multiply: number; delta: number; name?: string };
const amounts = 'zero one two three four five six seven eight nine ten'.split(' ');
const number = (s: string) => (/^\d+$/.test(s) ? Number(s) : amounts.indexOf(s));
const deltaPattern =
  /^(?:(add|increase by|remove|subtract|decrease by|reduce by|take away) )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)( more| extra| less| fewer)?(?: portions?| plates?| servings?)?(?: of (?:it|that|the same))?$/;
export function adjustment(raw: string): Adjustment | undefined {
  const text = raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!।]+$/, '')
    .replace(/^(?:yes|yeah|haan),? (?:but |lekin )?/, '')
    .replace(/^(?:can|could|would) you (?:please )?(.+?)\??$/, '$1')
    .replace(/^(?:multiply (?:it|that|the quantity) by |make (?:it|that) )([23]) (?:times|x)$/, '$1x')
    .replace(/^multiply (?:it|that|the quantity) by ([23])$/, '$1x')
    .replace(
      /^(?:increase|decrease|reduce) (?:it|that|the quantity|the qty) by /,
      (match) => match.split(' ')[0] + ' by ',
    )
    .replace(/^(double|triple|halve) (?:it|this|that) again$/, '$1 it')
    .replace(/^do (?:it|that) (twice|thrice)$/, '$1')
    .replace(/^make (?:it|that) (?:a )?double$/, 'double')
    .replace(/^(?:please|pls|plz|just) /, '')
    .replace(/,? (?:please|pls|plz)$/, '');
  if (/^(?:(?:isko|ise|quantity|isey) )?(?:double|dugna|duguna) (?:kar do|karo|kardo)$/.test(text))
    return { multiply: 2, delta: 0 };
  if (
    /^(?:(?:add|give me|get me|i want|i need|can i have|can i get) )?(?:another(?: one| portion| plate| serving)?|add another one|another of (?:those|these)|one more of the same|one more like that|one more please|same again|ek aur(?: (?:add )?(?:karo|kar do|kardo|chahiye))?)$/.test(
      text,
    )
  )
    return { multiply: 1, delta: 1 };
  if (/^(?:half|halve)(?: it| that| the quantity| the order)?$|^(?:make it |cut it in )half$/.test(text))
    return { multiply: 0.5, delta: 0 };
  const multiplier =
    /^(?:(?:make (?:it|that|this) )?(double|triple|twice|thrice|2x|3x|x2|x3)(?: (?:it|this|that|the same|the order|my order|the quantity|the qty|this item|the portion|the amount|as much|as many))?|(?:make|increase) (?:the )?quantity (?:by )?([23])x)$/.exec(
      text,
    );
  if (multiplier) return { multiply: /triple|thrice|3/.test(text) ? 3 : 2, delta: 0 };
  // Never substitute an unknown name, even in a one-line cart.
  const named = /^(double|triple) (?:the |my )?([a-z][a-z ]{1,58})$/.exec(text);
  if (named) return { multiply: named[1] === 'double' ? 2 : 3, delta: 0, name: named[2] };
  const m = deltaPattern.exec(
    text.replace(
      /^(?:give me|get me|i want|i need|can i have|can i get) (?=\w+ (?:more|extra|less|fewer)\b)/,
      '',
    ),
  );
  if (!m || (!m[1] && !m[3]) || (m[1] === 'add' && !m[3])) return;
  const reduce = /^(?:remove|subtract|decrease by|reduce by|take away)$/.test(m[1] ?? '');
  const less = m[3] === ' less' || m[3] === ' fewer';
  if (m[1] && !reduce && less) return;
  return { multiply: 1, delta: number(m[2]) * (less || reduce ? -1 : 1) };
}

export function lineNumber(raw: string, lines: { name: string }[]) {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/[.!।]+$/, '')
    .replace(/^the /, '');
  const ordinal = /^(?:item |line |option |#)?(\d{1,2}|first|second|third|fourth|fifth|last)(?: one)?$/.exec(
    text,
  );
  if (ordinal)
    return ordinal[1] === 'last'
      ? lines.length - 1
      : (Number(ordinal[1]) || ['', 'first', 'second', 'third', 'fourth', 'fifth'].indexOf(ordinal[1])) - 1;
  const words = text.replace(/[()]/g, '').split(/\s+/);
  const matches = lines
    .map((l, i) => ({ i, words: Array.from(l.name.toLowerCase().match(/[a-z]+/g) ?? []) }))
    .filter((l) => words.every((word) => l.words.includes(word)));
  return matches.length === 1 ? matches[0].i : undefined;
}

export function smartPick(
  text: string,
  choices: { price: number; servings?: number; rating?: number; eta_minutes: number; spice_level: number }[],
) {
  const m =
    /^(?:(which(?: one| option)?(?: is| arrives)?|what(?: is|'s)|show me|add|pick|take|choose|i(?:'|’)ll take) )?(?:the )?(cheapest|least expensive|most affordable|fastest|quickest|soonest|highest rated|best rated|least spicy|mildest|spiciest)(?: one| option| dish)?(?: please)?[.!?]*$/.exec(
      text,
    );
  if (!m || !choices.length) return;
  const metric = m[2];
  const values = choices.map((c) =>
    /rated/.test(metric)
      ? -(c.rating ?? 0)
      : /fastest|quickest|soonest/.test(metric)
        ? c.eta_minutes
        : /spicy|mildest|spiciest/.test(metric)
          ? c.spice_level * (metric === 'spiciest' ? -1 : 1)
          : c.price * (c.servings ?? 1),
  );
  const best = Math.min(...values);
  const ids = values.flatMap((v, i) => (v === best ? [i] : []));
  const select = !!m[1] && /^(?:add|pick|take|choose|i)/.test(m[1]) && !text.endsWith('?');
  return { metric, ids, select };
}
