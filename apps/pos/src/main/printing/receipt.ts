import { formatMinor } from '@dineflow/tax-core';
import type { PosOrder, PosShift, ReceiptHeader } from '@dineflow/shared-types';

/**
 * A printable document as plain parts, so the same receipt can go to an
 * ESC/POS thermal printer or to a normal Windows printer.
 */
export type DocPart =
  | { kind: 'title'; text: string }
  | { kind: 'center'; text: string; bold?: boolean }
  | { kind: 'text'; text: string }
  | { kind: 'row'; left: string; right: string; bold?: boolean }
  | { kind: 'rule' }
  | { kind: 'feed' };

export interface PrintDoc {
  parts: DocPart[];
  /** Open the cash drawer after printing. */
  openDrawer: boolean;
}

const METHOD_TEXT = { CASH: 'Cash', CARD_TERMINAL: 'Card (bank machine)', CARD_INTEGRATED: 'Card' } as const;
const CHANNEL_TEXT = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' } as const;

export interface ReceiptOptions {
  header: ReceiptHeader;
  currencyCode: string;
  taxName: string;
  notice: readonly string[];
  cashierName: string;
  timeZone: string;
  /** 2nd and later prints say COPY. */
  copy: boolean;
}

/** Formats a time in the restaurant's time zone, e.g. 04/12/2026 10:30. */
export function localTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(iso))
    .replace(',', '');
}

/**
 * The customer's receipt. It is a receipt, never a tax invoice: it shows the
 * total including tax and the country pack's notice (for Sri Lanka, "This is
 * not a tax invoice"). VAT tax invoices are issued by the cloud (Stage 10).
 */
export function receiptDoc(order: PosOrder, o: ReceiptOptions): PrintDoc {
  const money = (n: number) => formatMinor(n, 2);
  const parts: DocPart[] = [
    { kind: 'title', text: o.header.businessName },
    { kind: 'center', text: o.header.branchName },
    { kind: 'center', text: o.header.address },
  ];
  if (o.header.phone) parts.push({ kind: 'center', text: `Tel ${o.header.phone}` });
  parts.push({ kind: 'rule' });
  parts.push({ kind: 'row', left: `RECEIPT ${order.receiptNo}`, right: o.copy ? 'COPY' : '', bold: true });
  parts.push({ kind: 'text', text: localTime(order.paidAt ?? order.updatedAt, o.timeZone) });
  const who = order.tableLabel ? `Table ${order.tableLabel}` : (order.customerName ?? '');
  parts.push({ kind: 'text', text: `${CHANNEL_TEXT[order.channel]}${who ? ` - ${who}` : ''}` });
  parts.push({ kind: 'text', text: `Served by ${o.cashierName}` });
  parts.push({ kind: 'rule' });
  for (const l of order.lines.filter((x) => !x.voidedAt)) {
    parts.push({ kind: 'row', left: `${l.quantity} x ${l.name}`, right: money(l.quantity * l.unitPriceMinor) });
    const extras = [l.variantName, ...l.modifiers.map((m) => `+ ${m.name}`)].filter(Boolean).join(', ');
    if (extras) parts.push({ kind: 'text', text: `   ${extras}` });
    if (l.lineDiscountMinor > 0) parts.push({ kind: 'row', left: '   Discount', right: `-${money(l.lineDiscountMinor)}` });
  }
  parts.push({ kind: 'rule' });
  const orderDiscount = order.discountMinor - order.lines.filter((x) => !x.voidedAt).reduce((s, l) => s + l.lineDiscountMinor, 0);
  if (orderDiscount > 0) parts.push({ kind: 'row', left: 'Discount', right: `-${money(orderDiscount)}` });
  parts.push({ kind: 'row', left: `TOTAL ${o.currencyCode} (incl. ${o.taxName})`, right: money(order.totalMinor), bold: true });
  for (const p of order.payments.filter((x) => x.status === 'APPROVED')) {
    const label = p.amountMinor < 0 ? `Refund ${METHOD_TEXT[p.method]}` : METHOD_TEXT[p.method];
    parts.push({ kind: 'row', left: label, right: money(p.tenderedMinor ?? p.amountMinor) });
    if (p.reference && p.amountMinor > 0 && p.method !== 'CASH') parts.push({ kind: 'text', text: `   Approval ${p.reference}${p.cardLast4 ? ` card ****${p.cardLast4}` : ''}` });
    if (p.changeMinor > 0) parts.push({ kind: 'row', left: 'Change', right: money(p.changeMinor) });
  }
  if (order.status === 'REFUNDED') parts.push({ kind: 'center', text: 'REFUNDED', bold: true });
  parts.push({ kind: 'rule' });
  for (const line of o.notice) parts.push({ kind: 'center', text: line });
  parts.push({ kind: 'center', text: 'Thank you' });
  parts.push({ kind: 'feed' });
  const tookCash = order.payments.some((p) => p.method === 'CASH' && p.status === 'APPROVED');
  return { parts, openDrawer: tookCash && !o.copy };
}

/** End-of-shift report (Z when closed, X while open). */
export function shiftDoc(shift: PosShift, o: { header: ReceiptHeader; currencyCode: string; timeZone: string; tillCode: string }): PrintDoc {
  const money = (n: number) => formatMinor(n, 2);
  const t = shift.totals;
  const parts: DocPart[] = [
    { kind: 'title', text: shift.status === 'CLOSED' ? 'SHIFT CLOSE (Z)' : 'SHIFT SO FAR (X)' },
    { kind: 'center', text: `${o.header.branchName} - till ${o.tillCode}` },
    { kind: 'rule' },
    { kind: 'row', left: 'Opened', right: localTime(shift.openedAt, o.timeZone) },
  ];
  if (shift.closedAt) parts.push({ kind: 'row', left: 'Closed', right: localTime(shift.closedAt, o.timeZone) });
  parts.push(
    { kind: 'rule' },
    { kind: 'row', left: 'Orders paid', right: String(t.orders) },
    { kind: 'row', left: `Sales ${o.currencyCode}`, right: money(t.salesMinor), bold: true },
    { kind: 'row', left: 'Of which tax', right: money(t.taxMinor) },
    { kind: 'row', left: 'Discounts given', right: money(t.discountMinor) },
    { kind: 'row', left: 'Refunds', right: money(t.refundsMinor) },
    { kind: 'row', left: 'Voided orders', right: String(t.voidedOrders) },
    { kind: 'rule' },
    { kind: 'row', left: 'Cash', right: money(t.byMethod.CASH) },
    { kind: 'row', left: 'Card (bank machine)', right: money(t.byMethod.CARD_TERMINAL) },
    { kind: 'row', left: 'Card', right: money(t.byMethod.CARD_INTEGRATED) },
    { kind: 'rule' },
    { kind: 'row', left: 'Opening float', right: money(shift.openingFloatMinor) },
    { kind: 'row', left: 'Paid in', right: money(t.payInsMinor) },
    { kind: 'row', left: 'Paid out', right: money(t.payOutsMinor) },
    { kind: 'row', left: 'Cash expected', right: money(t.expectedCashMinor), bold: true },
  );
  if (shift.countedCashMinor !== null) {
    parts.push({ kind: 'row', left: 'Cash counted', right: money(shift.countedCashMinor), bold: true });
    parts.push({ kind: 'row', left: 'Difference', right: money(shift.varianceMinor ?? 0), bold: true });
    if (shift.closeNote) parts.push({ kind: 'text', text: `Note: ${shift.closeNote}` });
  }
  parts.push({ kind: 'feed' });
  return { parts, openDrawer: false };
}

/** A kitchen ticket: big number, where it goes, what to make. No prices. */
export function kitchenDoc(
  t: {
    number: number;
    kind: 'NEW' | 'CANCEL';
    station: string;
    receiptNo: string;
    channel: keyof typeof CHANNEL_TEXT;
    tableLabel: string | null;
    customerName: string | null;
    createdAt: string;
    lines: { quantity: number; name: string; variantName: string | null; modifiers: string[]; note: string | null }[];
  },
  timeZone: string,
  copy = false,
): PrintDoc {
  const where = t.tableLabel ? `TABLE ${t.tableLabel}` : `${CHANNEL_TEXT[t.channel].toUpperCase()}${t.customerName ? ` ${t.customerName}` : ''}`;
  const parts: DocPart[] = [];
  if (t.kind === 'CANCEL') parts.push({ kind: 'title', text: '*** CANCEL ***' });
  parts.push({ kind: 'title', text: `#${t.number} ${where}` });
  parts.push({ kind: 'center', text: `${t.station} - ${t.receiptNo} - ${localTime(t.createdAt, timeZone)}${copy ? ' - COPY' : ''}` });
  parts.push({ kind: 'rule' });
  for (const l of t.lines) {
    parts.push({ kind: 'row', left: `${l.quantity} x ${l.name}`, right: '', bold: true });
    const extras = [l.variantName, ...l.modifiers.map((m) => `+ ${m}`)].filter(Boolean).join(', ');
    if (extras) parts.push({ kind: 'text', text: `   ${extras}` });
    if (l.note) parts.push({ kind: 'text', text: `   NOTE: ${l.note}` });
  }
  if (t.kind === 'CANCEL') parts.push({ kind: 'center', text: 'Stop making these items', bold: true });
  parts.push({ kind: 'feed' });
  return { parts, openDrawer: false };
}
