import type { PosOrder } from '@dineflow/shared-types';

const STATUSES = new Set(['OPEN', 'SENT_TO_KITCHEN', 'PAID', 'VOIDED', 'REFUNDED']);
const METHODS = new Set(['CASH', 'CARD_TERMINAL', 'CARD_INTEGRATED', 'VOUCHER']);
const PAYMENT_STATUSES = new Set(['PENDING', 'APPROVED', 'DECLINED', 'REFUNDED']);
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
  if (o.customerId !== undefined && !isOptStr(o.customerId, 36)) return 'customerId';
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
    if (l.promoDiscountMinor !== undefined && !isInt(l.promoDiscountMinor)) return `lines[${i}].promoDiscountMinor`;
    if (l.rewardOf !== undefined && !isOptStr(l.rewardOf, 36)) return `lines[${i}].rewardOf`;
    if (l.modifiers !== undefined && !Array.isArray(l.modifiers)) return `lines[${i}].modifiers`;
  }
  // Automatic promotions arrive from Stage 7 tills (customer intelligence).
  if (o.promotions !== undefined && o.promotions !== null) {
    const pr = o.promotions as Record<string, unknown>;
    if (typeof pr !== 'object' || !Array.isArray(pr.applied) || pr.applied.length > 50) return 'promotions';
    if (!isInt(pr.orderDiscountMinor) || !isInt(pr.totalDiscountMinor)) return 'promotions amounts';
    if (typeof pr.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pr.date) || typeof pr.time !== 'string' || !/^\d{2}:\d{2}$/.test(pr.time)) return 'promotions.date';
    if (!isInt(pr.weekday) || (pr.weekday as number) > 6) return 'promotions.weekday';
    if (!Array.isArray(pr.couponCodes) || pr.couponCodes.length > 10 || !pr.couponCodes.every((c) => isStr(c, 32))) return 'promotions.couponCodes';
    for (const [i, raw] of (pr.applied as unknown[]).entries()) {
      const a = raw as Record<string, unknown>;
      if (typeof a !== 'object' || a === null || !isStr(a.promotionId, 36) || !isInt(a.version, 1) || !isStr(a.name, 120)) return `promotions.applied[${i}]`;
      if (!isInt(a.discountMinor) || !isInt(a.freeUnits) || !isOptStr(a.couponCode ?? null, 32)) return `promotions.applied[${i}] amounts`;
    }
  }
  // Loyalty points used on the order (customer intelligence, stage 10).
  if (o.loyalty !== undefined && o.loyalty !== null) {
    const l = o.loyalty as Record<string, unknown>;
    if (typeof l !== 'object' || !isStr(l.customerId, 36)) return 'loyalty';
    if (!isInt(l.points, 1) || !isInt(l.pointValueMinor, 1) || !isInt(l.amountMinor)) return 'loyalty amounts';
    if (l.rewardId !== undefined && l.rewardId !== null) {
      // A reward from the rewards catalogue (loyalty v2): its value is set by the restaurant, not by the points.
      if (!isStr(l.rewardId, 12)) return 'loyalty.rewardId';
      if (l.rewardName !== undefined && l.rewardName !== null && !isStr(l.rewardName, 60)) return 'loyalty.rewardName';
    } else if ((l.amountMinor as number) > (l.points as number) * (l.pointValueMinor as number)) {
      // Never more discount than the points are worth.
      return 'loyalty.amountMinor';
    }
  }
  if (o.serviceCharge !== undefined && o.serviceCharge !== null) {
    const sc = o.serviceCharge as Record<string, unknown>;
    if (typeof sc !== 'object' || !isInt(sc.basisPoints)) return 'serviceCharge';
    for (const k of ['netMinor', 'taxMinor', 'totalMinor']) if (!isInt(sc[k])) return `serviceCharge.${k}`;
  }
  // Payments arrive from Stage 8 tills; older tills do not send them.
  if (o.payments !== undefined) {
    if (!Array.isArray(o.payments) || o.payments.length > 50) return 'payments';
    for (const [i, raw] of (o.payments as unknown[]).entries()) {
      const pay = raw as Record<string, unknown>;
      if (typeof pay !== 'object' || pay === null || !isStr(pay.id, 36)) return `payments[${i}]`;
      if (!METHODS.has(pay.method as string) || !PAYMENT_STATUSES.has(pay.status as string)) return `payments[${i}].method`;
      if (typeof pay.amountMinor !== 'number' || !Number.isSafeInteger(pay.amountMinor)) return `payments[${i}].amountMinor`;
      if (!isOptStr(pay.reference, 64) || !isOptStr(pay.cardLast4, 4)) return `payments[${i}].reference`;
    }
  }
  // Vouchers used on the order (voucher module). A sale is never refused for a voucher problem the cloud can flag.
  if (o.vouchers !== undefined && o.vouchers !== null) {
    if (!Array.isArray(o.vouchers) || o.vouchers.length > 20) return 'vouchers';
    for (const [i, raw] of (o.vouchers as unknown[]).entries()) {
      const v = raw as Record<string, unknown>;
      if (typeof v !== 'object' || v === null || !isStr(v.code, 40)) return `vouchers[${i}]`;
      if (v.kind !== 'DISCOUNT' && v.kind !== 'STORED_VALUE') return `vouchers[${i}].kind`;
      if (v.mode !== 'ONLINE' && v.mode !== 'OFFLINE') return `vouchers[${i}].mode`;
      if (!isInt(v.amountMinor) || !isOptStr(v.paymentId ?? null, 36) || !isOptStr(v.reservationKey ?? null, 80)) return `vouchers[${i}] amounts`;
      if (v.kind === 'STORED_VALUE' && !isStr(v.paymentId, 36)) return `vouchers[${i}].paymentId`;
      if (!isDate(v.appliedAt) || !isStr(v.appliedBy, 40)) return `vouchers[${i}].appliedAt`;
      if (!isOptStr(v.overrideBy ?? null, 40) || !isOptStr(v.overrideReason ?? null, 200)) return `vouchers[${i}].override`;
    }
  }
  // Invoice requests arrive from Stage 10 tills. The TIN itself is checked when the cloud issues the invoice.
  if (o.invoiceRequest !== undefined && o.invoiceRequest !== null) {
    const r = o.invoiceRequest as Record<string, unknown>;
    if (typeof r !== 'object') return 'invoiceRequest';
    if (r.kind !== 'TAX_INVOICE' && r.kind !== 'COMMERCIAL_INVOICE') return 'invoiceRequest.kind';
    if (!isOptStr(r.buyerTin, 20)) return 'invoiceRequest.buyerTin';
    if (!isStr(r.buyerName, 200) || !isStr(r.buyerAddress, 400)) return 'invoiceRequest.buyer';
    if (!isStr(r.requestedBy, 36) || !isDate(r.requestedAt)) return 'invoiceRequest.requestedAt';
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

/** Checks a till shift (cash drawer session) the till sent. */
export function shiftSnapshotProblem(p: unknown, aggregateId: string): string | null {
  if (typeof p !== 'object' || p === null) return 'payload is not a shift';
  const s = p as Record<string, unknown>;
  if (s.id !== aggregateId || !isStr(s.id, 36)) return 'payload id does not match aggregateId';
  if (s.status !== 'OPEN' && s.status !== 'CLOSED') return 'status';
  if (typeof s.businessDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.businessDate)) return 'businessDate';
  if (!isDate(s.openedAt) || !isInt(s.openingFloatMinor) || !isInt(s.version, 1)) return 'opening';
  if (s.status === 'CLOSED' && (!isDate(s.closedAt) || !isInt(s.countedCashMinor))) return 'closing';
  if (!Array.isArray(s.movements) || typeof s.totals !== 'object' || s.totals === null) return 'totals';
  return null;
}
