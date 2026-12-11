import type { CustomerSummary, PosOrderLine } from '@dineflow/shared-types';
import type { PosDatabase } from '../db/database.js';

/**
 * A customer's purchase summary from this till's own orders, for when the
 * till cannot reach the cloud. Only PAID orders count, as in the cloud.
 */
export function localCustomerSummary(db: PosDatabase, customerId: string): CustomerSummary {
  const orders = db
    .prepare(`SELECT id, total_minor, coalesce(paid_at, opened_at) AS at FROM orders WHERE customer_id = ? AND status = 'PAID' ORDER BY at`)
    .all(customerId) as { id: string; total_minor: number; at: string }[];
  const total = orders.reduce((s, o) => s + o.total_minor, 0);
  const items = new Map<string, { id: string; name: string; orders: number }>();
  const lines = db.prepare('SELECT order_id, product_id, name FROM order_lines WHERE order_id = ? AND voided_at IS NULL');
  for (const o of orders) {
    const seen = new Set<string>();
    for (const l of lines.all(o.id) as (Pick<PosOrderLine, 'name'> & { product_id: string })[]) {
      if (seen.has(l.product_id)) continue;
      seen.add(l.product_id);
      const item = items.get(l.product_id) ?? { id: l.product_id, name: l.name, orders: 0 };
      item.orders++;
      items.set(l.product_id, item);
    }
  }
  return {
    customerId,
    source: 'THIS_TILL',
    orders: orders.length,
    totalSpendMinor: total,
    averageOrderMinor: orders.length ? Math.round(total / orders.length) : 0,
    firstPurchaseAt: orders[0]?.at ?? null,
    lastPurchaseAt: orders[orders.length - 1]?.at ?? null,
    favouriteProducts: [...items.values()].sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name)).slice(0, 3),
    segments: [],
  };
}
