import { formatMinor } from '@dineflow/tax-core';
import type { PosOrder, PosShift, ReceiptHeader, TaxDocumentView } from '@dineflow/shared-types';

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

const METHOD_TEXT = { CASH: 'Cash', CARD_TERMINAL: 'Card (bank machine)', CARD_INTEGRATED: 'Card', VOUCHER: 'Voucher' } as const;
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
  /** The customer asked for a tax invoice that the cloud has not issued yet (till offline, Stage 10). */
  invoiceToFollow?: boolean;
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
  const promoName = (id: string) => order.promotions?.applied.find((a) => a.promotionId === id)?.name ?? 'promotion';
  for (const l of order.lines.filter((x) => !x.voidedAt)) {
    parts.push({ kind: 'row', left: `${l.quantity} x ${l.name}`, right: money(l.quantity * l.unitPriceMinor) });
    const extras = [l.variantName, ...l.modifiers.map((m) => `+ ${m.name}`)].filter(Boolean).join(', ');
    if (extras) parts.push({ kind: 'text', text: `   ${extras}` });
    if (l.rewardOf) parts.push({ kind: 'text', text: `   FREE - ${promoName(l.rewardOf)}` });
    if (l.lineDiscountMinor > 0) parts.push({ kind: 'row', left: '   Discount', right: `-${money(l.lineDiscountMinor)}` });
  }
  parts.push({ kind: 'rule' });
  // Automatic promotions, one row each with what it saved; then any manual order discount.
  const promotions = order.promotions?.applied ?? [];
  for (const a of promotions) parts.push({ kind: 'row', left: a.name, right: `-${money(a.discountMinor)}` });
  const manualLines = order.lines.filter((x) => !x.voidedAt).reduce((s, l) => s + l.lineDiscountMinor, 0);
  // Loyalty points used (Stage 10).
  const points = order.loyalty?.amountMinor ?? 0;
  if (order.loyalty && points > 0) parts.push({ kind: 'row', left: order.loyalty.rewardName ? `${order.loyalty.rewardName} (${order.loyalty.points} points)` : `Points used (${order.loyalty.points})`, right: `-${money(points)}` });
  const orderDiscount = order.discountMinor - manualLines - promotions.reduce((s, a) => s + a.discountMinor, 0) - points;
  if (orderDiscount > 0) parts.push({ kind: 'row', left: 'Discount', right: `-${money(orderDiscount)}` });
  if (promotions.length) parts.push({ kind: 'row', left: 'You saved', right: money(order.discountMinor) });
  const service = order.serviceCharge;
  if (service && service.totalMinor > 0) parts.push({ kind: 'row', left: `Service charge ${service.basisPoints / 100}%`, right: money(service.totalMinor) });
  parts.push({ kind: 'row', left: `TOTAL ${o.currencyCode} (incl. ${o.taxName})`, right: money(order.totalMinor), bold: true });
  for (const p of order.payments.filter((x) => x.status === 'APPROVED')) {
    const label = p.amountMinor < 0 ? `Refund ${METHOD_TEXT[p.method]}` : METHOD_TEXT[p.method];
    parts.push({ kind: 'row', left: label, right: money(p.tenderedMinor ?? p.amountMinor) });
    // A voucher code is money: only its last 4 characters are printed.
    if (p.method === 'VOUCHER' && p.reference && p.amountMinor > 0) parts.push({ kind: 'text', text: `   Voucher ****${p.reference.slice(-4)}` });
    else if (p.reference && p.amountMinor > 0 && p.method !== 'CASH') parts.push({ kind: 'text', text: `   Approval ${p.reference}${p.cardLast4 ? ` card ****${p.cardLast4}` : ''}` });
    if (p.changeMinor > 0) parts.push({ kind: 'row', left: 'Change', right: money(p.changeMinor) });
  }
  if (order.status === 'REFUNDED') parts.push({ kind: 'center', text: 'REFUNDED', bold: true });
  parts.push({ kind: 'rule' });
  for (const line of o.notice) parts.push({ kind: 'center', text: line });
  if (o.invoiceToFollow) {
    const kind = order.invoiceRequest?.kind === 'COMMERCIAL_INVOICE' ? 'INVOICE' : 'TAX INVOICE';
    parts.push({ kind: 'center', text: `${kind} TO FOLLOW`, bold: true });
    parts.push({ kind: 'center', text: `For ${order.invoiceRequest?.buyerName ?? ''}. Issued separately.` });
  }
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
    ...(t.serviceChargeMinor ? ([{ kind: 'row', left: 'Of which service charge', right: money(t.serviceChargeMinor) }] as DocPart[]) : []),
    { kind: 'row', left: 'Discounts given', right: money(t.discountMinor) },
    { kind: 'row', left: 'Refunds', right: money(t.refundsMinor) },
    { kind: 'row', left: 'Voided orders', right: String(t.voidedOrders) },
    { kind: 'rule' },
    { kind: 'row', left: 'Cash', right: money(t.byMethod.CASH) },
    { kind: 'row', left: 'Card (bank machine)', right: money(t.byMethod.CARD_TERMINAL) },
    { kind: 'row', left: 'Card', right: money(t.byMethod.CARD_INTEGRATED) },
    ...(t.giftVoucherSales?.count
      ? ([
          { kind: 'rule' },
          { kind: 'text', text: `Gift vouchers sold: ${t.giftVoucherSales.count} (not sales)` },
          { kind: 'row', left: '  Cash', right: money(t.giftVoucherSales.cashMinor) },
          { kind: 'row', left: '  Card', right: money(t.giftVoucherSales.cardMinor) },
        ] as DocPart[])
      : []),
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

/**
 * A document the cloud issued (VAT tax invoice, credit note, commercial
 * invoice), printed exactly as issued. The till never changes it. Every print
 * after the first says COPY ONLY (VAT Act s.20(5): a lost tax invoice is
 * replaced only by a copy clearly marked as a copy).
 */
export function taxDocumentDoc(d: TaxDocumentView, copy: boolean): PrintDoc {
  const money = (n: number) => formatMinor(n, 2);
  const rate = (bp: number | null) => (bp === null ? '' : `${bp / 100}%`);
  const parts: DocPart[] = [{ kind: 'title', text: d.title }];
  if (copy) parts.push({ kind: 'center', text: 'COPY ONLY', bold: true });
  for (const n of d.notices) parts.push({ kind: 'center', text: n, bold: true });
  parts.push(
    { kind: 'rule' },
    { kind: 'row', left: 'No.', right: d.documentNumber, bold: true },
    { kind: 'row', left: 'Date', right: d.issueDate },
    { kind: 'row', left: 'Date of supply', right: d.supplyDate },
    { kind: 'row', left: 'Receipt', right: d.receiptNo },
  );
  if (d.relatesToNumber) parts.push({ kind: 'row', left: 'For invoice', right: d.relatesToNumber });
  if (d.reason) parts.push({ kind: 'text', text: `Reason: ${d.reason}` });
  const party = (label: string, p: TaxDocumentView['supplier']) => {
    parts.push({ kind: 'rule' }, { kind: 'text', text: `${label}: ${p.name}` });
    if (p.tin) parts.push({ kind: 'text', text: `TIN ${p.tin}` });
    parts.push({ kind: 'text', text: p.address });
  };
  party('Supplier', d.supplier);
  party('Purchaser', d.buyer);
  parts.push({ kind: 'rule' });
  for (const l of d.lines) {
    parts.push({ kind: 'row', left: `${l.quantity} ${l.unitCode} ${l.description}`, right: money(l.totalMinor) });
    if (d.type !== 'COMMERCIAL_INVOICE') parts.push({ kind: 'text', text: `   excl. VAT ${money(l.netMinor)}  VAT ${rate(l.rateBasisPoints)} ${money(l.taxMinor)}` });
  }
  parts.push({ kind: 'rule' });
  if (d.type !== 'COMMERCIAL_INVOICE') {
    for (const b of d.breakdown) {
      parts.push({ kind: 'row', left: `Value excl. VAT @ ${rate(b.rateBasisPoints)}`, right: money(b.netMinor) });
      parts.push({ kind: 'row', left: `VAT @ ${rate(b.rateBasisPoints)}`, right: money(b.taxMinor) });
    }
  }
  parts.push({ kind: 'row', left: `TOTAL ${d.currencyCode}`, right: money(d.totalMinor), bold: true });
  if (d.otherLines.length) {
    parts.push({ kind: 'rule' }, { kind: 'center', text: 'Not subject to VAT (same sale)' });
    for (const l of d.otherLines) parts.push({ kind: 'row', left: `${l.quantity} ${l.unitCode} ${l.description}`, right: money(l.totalMinor) });
    parts.push({ kind: 'row', left: 'Total not subject to VAT', right: money(d.otherLines.reduce((s, l) => s + l.totalMinor, 0)) });
  }
  parts.push({ kind: 'feed' });
  return { parts, openDrawer: false };
}
