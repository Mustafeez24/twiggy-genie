import { z } from 'zod';

export const constraints = z.strictObject({
  allergens: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  max_total: z.number().int().nonnegative().optional(),
  veg: z.boolean().optional(),
  jain: z.boolean().optional(),
});
export type Limits = z.infer<typeof constraints>;

export function normalizeAllergens(names: string[]) {
  const aliases: Record<string, string> = {
    peanuts: 'peanut',
    'ground nut': 'peanut',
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
      names.map((name) => {
        const key = name.trim().toLowerCase();
        return Object.hasOwn(aliases, key) ? aliases[key] : key;
      }),
    ),
  ];
}

export function tighten(...limits: Limits[]): Limits {
  const caps = limits.flatMap((l) => (l.max_total == null ? [] : [l.max_total]));
  return {
    allergens: normalizeAllergens(limits.flatMap((l) => l.allergens ?? [])),
    ...(caps.length ? { max_total: Math.min(...caps) } : {}),
    veg: limits.some((l) => l.veg || l.jain),
    jain: limits.some((l) => l.jain),
  };
}

export const edit = z.strictObject({
  dish_id: z.string().regex(/^D\d{4}$/),
  quantity: z.number().int().min(1).max(20).optional(),
  action: z.enum(['add', 'set', 'remove', 'swap']).optional(),
  replace_dish_id: z
    .string()
    .regex(/^D\d{4}$/)
    .optional(),
  expected_version: z.number().int().nonnegative().optional(),
  constraints: constraints.optional(),
});
