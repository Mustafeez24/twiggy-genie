import { z } from 'zod';
import { constraints } from '../rules.js';

// Preserve the public { result: ... } envelope for existing MCP clients.
const amount = z.number().int().nonnegative();
const dish = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  name: z.string(),
  price: amount,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  allergens: z.array(z.string()),
  spice_level: amount,
  prep_minutes: amount,
  rating: z.number(),
  available: z.boolean(),
  reason: z.string(),
});
const cart = z.object({
  restaurant_name: z.string().nullable(),
  restaurant_id: z.string().nullable(),
  constraints,
  version: amount,
  total: amount,
  eta_minutes: amount.nullable(),
  lines: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      price: amount,
      quantity: z.number().int().positive(),
      line_total: amount,
      spice_level: amount,
    }),
  ),
});
const preview = cart.extend({
  city: z.string(),
  address: z.string(),
  profile_version: amount,
  confirmation_id: z.string(),
  expires_in_seconds: amount,
  requires_extra_confirmation: z.boolean(),
  confirmation_stage: z.union([z.literal(0), z.literal(1)]),
});
const status = z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']);
const tracking = z.object({
  order_id: z.string(),
  status,
  timestamps: z.array(z.object({ status, at: z.string() })),
  can_cancel: z.boolean(),
  cancel_until: z.string(),
});

export const outputs = {
  search_restaurants: z.array(dish.extend({ eta_minutes: amount })),
  get_menu: z.object({
    restaurant: z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
      open_hours: z.string(),
    }),
    dishes: z.array(dish.extend({ eligible: z.boolean() })),
  }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: preview,
  place_order: z.union([
    z.object({ order_id: z.string(), status: z.literal('PLACED') }),
    preview.extend({ pending_second_confirmation: z.literal(true), confirmation_stage: z.literal(2) }),
  ]),
  track_order: tracking,
  cancel_order: tracking.extend({ status: z.literal('CANCELLED') }),
};
