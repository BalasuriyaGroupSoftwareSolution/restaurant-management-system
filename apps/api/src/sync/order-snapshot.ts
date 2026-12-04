import type { PosOrder } from '@dineflow/shared-types';

const STATUSES = new Set(['OPEN', 'SENT_TO_KITCHEN', 'PAID', 'VOIDED']);
const CHANNELS = new Set(['DINE_IN', 'TAKEAWAY', 'DELIVERY']);

const isInt = (v: unknown, min = 0) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
const isStr = (v: unknown, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isOptStr = (v: unknown, max = 500) => v === null || (typeof v === 'string' && v.length <= max);
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/**
 * Checks an order sent by a till has every field the cloud relies on.
 * Returns the first problem found, or null when it is usable.
 */
export function orderSnapshotProblem(p: unknown, aggregateId: string): string | null {
  if (typeof p !== 'object' || p === null) return 'payload is not an order';
  const o = p as Record<string, unknown>;
  if (o.id !== aggregateId) return 'payload id does not match aggregateId';
  if (!isStr(o.id, 36)) return 'id';
  if (!isStr(o.receiptNo, 32)) return 'receiptNo';
  if (!STATUSES.has(o.status as string)) return 'status';
  if (!CHANNELS.has(o.channel as string)) return 'channel';
  for (const k of ['tableLabel', 'customerName', 'customerPhone', 'deliveryAddress', 'note', 'voidReason']) {
    if (!isOptStr(o[k])) return k;
  }
  if (o.tableLabel !== null && (o.tableLabel as string).length > 40) return 'tableLabel';
  if (o.customerName !== null && (o.customerName as string).length > 120) return 'customerName';
  for (const k of ['netMinor', 'taxMinor', 'totalMinor', 'discountMinor']) if (!isInt(o[k])) return k;
  if (!isInt(o.version, 1)) return 'version';
  if (!isStr(o.packVersion, 32)) return 'packVersion';
  if (typeof o.businessDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.businessDate)) return 'businessDate';
  if (!isDate(o.openedAt) || !isDate(o.updatedAt)) return 'openedAt';
  if (!Array.isArray(o.lines) || o.lines.length > 500) return 'lines';
  for (const [i, raw] of (o.lines as unknown[]).entries()) {
    const l = raw as Record<string, unknown>;
    if (typeof l !== 'object' || l === null) return `lines[${i}]`;
    if (!isStr(l.id, 36) || !isStr(l.productId, 36) || !isStr(l.name)) return `lines[${i}]`;
    if (!isInt(l.quantity, 1) || !isInt(l.unitPriceMinor) || !isInt(l.lineDiscountMinor)) return `lines[${i}] amounts`;
    if (l.priceMode !== 'INCLUSIVE' && l.priceMode !== 'EXCLUSIVE') return `lines[${i}].priceMode`;
    if (!isStr(l.taxCategory, 32)) return `lines[${i}].taxCategory`;
  }
  const d = o.orderDiscount as Record<string, unknown> | null;
  if (d !== null && d !== undefined) {
    if (d.type === 'PERCENT' ? !isInt(d.basisPoints) || (d.basisPoints as number) > 10000 : d.type !== 'AMOUNT' || !isInt(d.amountMinor)) {
      return 'orderDiscount';
    }
  }
  return null;
}

export function asOrder(p: unknown): PosOrder {
  return p as PosOrder;
}
