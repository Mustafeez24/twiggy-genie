import { query } from '../db.js';

// All time windows are local to the six Indian delivery cities.
export function mealWindow(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(date),
  );
  if (hour >= 5 && hour < 11) return { meal: 'Breakfast', cuisine: 'South Indian' };
  if (hour >= 11 && hour < 16) return { meal: 'Lunch', cuisine: 'North Indian' };
  if (hour >= 16 && hour < 19) return { meal: 'Evening snacks', cuisine: 'Street Food' };
  if (hour >= 19 && hour < 23) return { meal: 'Dinner', cuisine: 'Biryani' };
  return { meal: 'Late-night picks', cuisine: 'Street Food' };
}

// Only ranking IDs leave the database. Prices, details and availability always
// come from authenticated MCP search. Never give the planner order records.
export async function favorites(userId: string) {
  const { rows } = await query(
    `SELECT i.dish_id,o.restaurant_id,count(*) AS frequency,max(o.created_at) AS latest
   FROM order_items i JOIN orders o ON o.id=i.order_id
   WHERE o.user_id=$1 AND o.status='DELIVERED'
   GROUP BY i.dish_id,o.restaurant_id
   ORDER BY frequency DESC, latest DESC, i.dish_id LIMIT 8`,
    [userId],
  );
  return rows.map((r) => ({ dish: String(r.dish_id), restaurant: String(r.restaurant_id) }));
}
