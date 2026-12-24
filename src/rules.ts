import { allergens as catalogueLabels } from './preferences.js';
import { z } from 'zod';

export const constraints = z.strictObject({
  allergens: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  max_eta: z.number().int().nonnegative().optional(),
  max_total: z.number().int().nonnegative().optional(),
  veg: z.boolean().optional(),
  jain: z.boolean().optional(),
});
export type Limits = z.infer<typeof constraints>;

export function normalizeAllergens(names: string[]) {
  const aliases: Record<string, string> = {
    peanuts: 'peanut',
    'ground nut': 'peanut',
    'ground nuts': 'peanut',
    'tree-nut': 'tree_nut',
    'tree-nuts': 'tree_nut',
    treenut: 'tree_nut',
    treenuts: 'tree_nut',
    cashews: 'tree_nut',
    almonds: 'tree_nut',
    walnut: 'tree_nut',
    walnuts: 'tree_nut',
    groundnuts: 'peanut',
    groundnut: 'peanut',
    'tree nut': 'tree_nut',
    'tree nuts': 'tree_nut',
    tree_nuts: 'tree_nut',
    almond: 'tree_nut',
    cashew: 'tree_nut',
    milk: 'dairy',
    eggs: 'egg',
    soya: 'soy',
  };
  return [
    ...new Set(
      names.flatMap((name) => {
        const key = name.trim().toLowerCase();
        if (key === 'nuts' || key === 'nut') return ['peanut', 'tree_nut'];
        return Object.hasOwn(aliases, key) ? aliases[key] : key;
      }),
    ),
  ];
}

export function supportedAllergens(names: string[]) {
  return normalizeAllergens(names).every((label) => Object.hasOwn(catalogueLabels, label));
}

export function tighten(...limits: Limits[]): Limits {
  const deadlines = limits.flatMap((l) => (l.max_eta == null ? [] : [l.max_eta]));
  const caps = limits.flatMap((l) => (l.max_total == null ? [] : [l.max_total]));
  return {
    allergens: normalizeAllergens(limits.flatMap((l) => l.allergens ?? [])),
    ...(deadlines.length ? { max_eta: Math.min(...deadlines) } : {}),
    ...(caps.length ? { max_total: Math.min(...caps) } : {}),
    veg: limits.some((l) => l.veg || l.jain),
    jain: limits.some((l) => l.jain),
  };
}

const cartLine = z.strictObject({
  dish_id: z.string().regex(/^D\d{4}$/),
  quantity: z.number().int().min(1).max(20).optional(),
});

export const edit = cartLine.extend({
  additional_items: z.array(cartLine).min(1).max(2).optional(),
  action: z.enum(['add', 'set', 'remove', 'swap', 'switch_restaurant']).optional(),
  replace_dish_id: z
    .string()
    .regex(/^D\d{4}$/)
    .optional(),
  expected_version: z.number().int().nonnegative().optional(),
  constraints: constraints.optional(),
});
