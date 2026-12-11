import type { PosOrder } from '@dineflow/shared-types';

/**
 * Purchase figures for one customer, worked out from the orders the tills
 * sent. Only PAID orders are purchases. VOIDED, REFUNDED and unpaid orders
 * (OPEN, SENT_TO_KITCHEN) never count as purchases; refunds are counted on
 * their own so a manager can see them.
 *
 * Pure function: the same orders always give the same figures. Used by the
 * customer profile and by the nightly customer statistics job.
 */

export interface PurchaseOrder {
  status: string;
  totalMinor: number;
  discountMinor: number;
  businessDate: string;
  /** When paid, or opened if the till did not say. */
  at: Date;
  /** Hour of day (0-23) and weekday (0 = Sunday) in the branch's time zone. */
  hour: number;
  weekday: number;
  lines: Pick<PosOrder['lines'][number], 'productId' | 'name' | 'quantity' | 'voidedAt' | 'lineDiscountMinor'>[];
}

export interface RankedItem {
  id: string;
  name: string;
  quantity: number;
  orders: number;
}

export interface PurchaseStats {
  /** Completed (paid) purchases. */
  orders: number;
  totalSpendMinor: number;
  averageOrderMinor: number;
  discountMinor: number;
  /** Paid orders that had any discount. */
  discountedOrders: number;
  refundedOrders: number;
  refundedMinor: number;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  /** Distinct trading days with a purchase. */
  visitDays: number;
  /** Average days between visits; null with fewer than two visits. */
  averageDaysBetweenVisits: number | null;
  favouriteProducts: RankedItem[];
  /** Most common hour (0-23) and weekday (0 = Sunday) of purchase; null with no purchases. */
  usualHour: number | null;
  usualWeekday: number | null;
}

const TOP = 5;

/** The most frequent key; ties go to the smallest key, so the answer is always the same. */
function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
}

export function rankItems(orders: PurchaseOrder[], keyOf: (line: PurchaseOrder['lines'][number]) => { id: string; name: string } | null, top = TOP): RankedItem[] {
  const items = new Map<string, RankedItem>();
  for (const o of orders) {
    const seen = new Set<string>();
    for (const l of o.lines) {
      if (l.voidedAt) continue;
      const key = keyOf(l);
      if (!key) continue;
      const item = items.get(key.id) ?? { id: key.id, name: key.name, quantity: 0, orders: 0 };
      item.quantity += l.quantity;
      if (!seen.has(key.id)) item.orders++;
      seen.add(key.id);
      items.set(key.id, item);
    }
  }
  return [...items.values()].sort((a, b) => b.orders - a.orders || b.quantity - a.quantity || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, top);
}

export function purchaseStats(all: PurchaseOrder[]): PurchaseStats {
  const paid = all.filter((o) => o.status === 'PAID').sort((a, b) => a.at.getTime() - b.at.getTime());
  const refunded = all.filter((o) => o.status === 'REFUNDED');
  const totalSpendMinor = paid.reduce((s, o) => s + o.totalMinor, 0);
  const days = [...new Set(paid.map((o) => o.businessDate))].sort();
  let averageDaysBetweenVisits: number | null = null;
  if (days.length >= 2) {
    const span = (Date.parse(days[days.length - 1]!) - Date.parse(days[0]!)) / 86_400_000;
    averageDaysBetweenVisits = Math.round((span / (days.length - 1)) * 10) / 10;
  }
  return {
    orders: paid.length,
    totalSpendMinor,
    averageOrderMinor: paid.length ? Math.round(totalSpendMinor / paid.length) : 0,
    discountMinor: paid.reduce((s, o) => s + o.discountMinor, 0),
    discountedOrders: paid.filter((o) => o.discountMinor > 0).length,
    refundedOrders: refunded.length,
    refundedMinor: refunded.reduce((s, o) => s + o.totalMinor, 0),
    firstPurchaseAt: paid[0]?.at.toISOString() ?? null,
    lastPurchaseAt: paid[paid.length - 1]?.at.toISOString() ?? null,
    visitDays: days.length,
    averageDaysBetweenVisits,
    favouriteProducts: rankItems(paid, (l) => ({ id: l.productId, name: l.name })),
    usualHour: mode(paid.map((o) => o.hour)),
    usualWeekday: mode(paid.map((o) => o.weekday)),
  };
}

/** Hour and weekday of a moment in a time zone. */
export function localHourAndWeekday(at: Date, timeZone: string): { hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  return { hour, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd) };
}
