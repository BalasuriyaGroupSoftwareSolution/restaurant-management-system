import { calculateOrder, formatMinor, parseToMinor, PriceMode, type CountryTaxPack, type OrderInput } from '@dineflow/tax-core';
import { DEFAULT_KITCHEN_STATION, OrderChannel, PaymentMethod, serviceChargeRate, type BranchMenuProduct, type PosOrder, type PosOrderLine, type PosPayment, type PosShift, type ServiceChargeSettings, type SyncPushEvent } from '@dineflow/shared-types';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import type { CashierSession } from './cashier-store';

export const CASHIER_TAX_PACK = SRI_LANKA_PACK;

export interface CartLine {
  id: string;
  product: BranchMenuProduct;
  variantId: string | null;
  variantName: string | null;
  modifiers: { id: string; name: string; priceMinor: number }[];
  quantity: number;
}

export interface SelectedPayment {
  method: 'CASH' | 'CARD_TERMINAL';
  tenderedMinor?: number;
  reference?: string;
  cardLast4?: string | null;
}

function taxLine(pack: CountryTaxPack, line: CartLine) {
  const rawPriceMode = line.product.priceMode;
  if (rawPriceMode !== PriceMode.INCLUSIVE && rawPriceMode !== PriceMode.EXCLUSIVE) {
    throw new Error(`${line.product.name} has an unsupported price mode`);
  }
  const category = pack.categories.find((item) => item.category === line.product.taxCategory)?.category;
  if (!category) throw new Error(`${line.product.name} has a tax category not supported by this tablet`);
  return {
    id: line.id,
    quantity: line.quantity,
    unitPriceMinor: productUnitPrice(line),
    priceMode: rawPriceMode,
    taxCategory: category,
  };
}

export function branchDate(timeZone: string, date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part('year');
  const month = part('month');
  const day = part('day');
  if (!year || !month || !day) throw new Error('Could not determine the branch trading date');
  return `${year}-${month}-${day}`;
}

export function productUnitPrice(line: CartLine): number {
  const base = line.variantId
    ? line.product.variants.find((variant) => variant.id === line.variantId)?.priceMinor
    : line.product.priceMinor;
  if (base === undefined) throw new Error('This item is no longer available in the downloaded menu');
  return base + line.modifiers.reduce((sum, modifier) => sum + modifier.priceMinor, 0);
}

/** This cashier sells takeaway only, so the service charge applies only where the branch adds it to takeaway. */
export const cashierServiceChargeBp = (settings: ServiceChargeSettings | undefined) => serviceChargeRate(settings, OrderChannel.Takeaway);

export function cartTotals(pack: CountryTaxPack, lines: CartLine[], date: string, serviceCharge?: ServiceChargeSettings): { totalMinor: number; serviceChargeMinor: number } {
  const r = calculateOrder(pack, {
    date,
    serviceChargeBasisPoints: cashierServiceChargeBp(serviceCharge),
    lines: lines.map((line) => taxLine(pack, line)),
  } satisfies OrderInput);
  return { totalMinor: r.totalMinor, serviceChargeMinor: r.serviceCharge?.totalMinor ?? 0 };
}

export function money(currencyCode: string, amountMinor: number): string {
  return `${currencyCode} ${formatMinor(amountMinor, 2)}`;
}

function event(type: string, aggregateId: string, payload: unknown, createdAt: string): SyncPushEvent {
  return {
    idempotencyKey: crypto.randomUUID(),
    type,
    aggregateId,
    payload,
    createdAt,
  };
}

function emptyTotals(openingFloatMinor: number): PosShift['totals'] {
  return {
    orders: 0,
    salesMinor: 0,
    taxMinor: 0,
    discountMinor: 0,
    serviceChargeMinor: 0,
    voidedOrders: 0,
    refundsMinor: 0,
    byMethod: {
      [PaymentMethod.Cash]: 0,
      [PaymentMethod.CardTerminal]: 0,
      [PaymentMethod.CardIntegrated]: 0,
      [PaymentMethod.Voucher]: 0,
    },
    payInsMinor: 0,
    payOutsMinor: 0,
    expectedCashMinor: openingFloatMinor,
  };
}

export function openBrowserShift(
  terminalCode: string,
  session: CashierSession,
  timeZone: string,
  openingFloatMinor: number,
  at = new Date().toISOString(),
): { shift: PosShift; event: SyncPushEvent } {
  if (!Number.isSafeInteger(openingFloatMinor) || openingFloatMinor < 0) throw new Error('Opening float must be a non-negative amount');
  const shift: PosShift = {
    id: crypto.randomUUID(),
    status: 'OPEN',
    businessDate: branchDate(timeZone, new Date(at)),
    openedBy: session.staffId,
    openedAt: at,
    openingFloatMinor,
    closedBy: null,
    closedAt: null,
    countedCashMinor: null,
    expectedCashMinor: openingFloatMinor,
    varianceMinor: null,
    closeNote: `Browser cashier ${terminalCode}`,
    version: 1,
    movements: [],
    totals: emptyTotals(openingFloatMinor),
  };
  return { shift, event: event('shift.opened', shift.id, shift, at) };
}

export function closeBrowserShift(
  shift: PosShift,
  session: CashierSession,
  countedCashMinor: number,
  at = new Date().toISOString(),
): { shift: PosShift; event: SyncPushEvent } {
  if (shift.status !== 'OPEN') throw new Error('This shift is already closed');
  if (!Number.isSafeInteger(countedCashMinor) || countedCashMinor < 0) throw new Error('Counted cash must be a non-negative amount');
  const closed: PosShift = {
    ...shift,
    status: 'CLOSED',
    closedBy: session.staffId,
    closedAt: at,
    countedCashMinor,
    varianceMinor: countedCashMinor - shift.totals.expectedCashMinor,
    version: shift.version + 1,
  };
  return { shift: closed, event: event('shift.closed', closed.id, closed, at) };
}

export function createPaidOrder(input: {
  terminalCode: string;
  receiptSequence: number;
  session: CashierSession;
  shift: PosShift;
  currencyCode: string;
  timeZone: string;
  lines: CartLine[];
  payment: SelectedPayment;
  /** The branch's setting from the cloud; missing = none. */
  serviceCharge?: ServiceChargeSettings;
  at?: string;
  pack?: CountryTaxPack;
}): { order: PosOrder; nextShift: PosShift; events: SyncPushEvent[] } {
  const at = input.at ?? new Date().toISOString();
  const pack = input.pack ?? CASHIER_TAX_PACK;
  if (input.shift.status !== 'OPEN') throw new Error('Open a till shift before taking sales');
  if (input.lines.length === 0) throw new Error('Add at least one item before taking payment');
  const businessDate = branchDate(input.timeZone, new Date(at));
  const orderId = crypto.randomUUID();
  const linesForTax = input.lines.map((line) => taxLine(pack, line));
  const serviceChargeBp = cashierServiceChargeBp(input.serviceCharge);
  const result = calculateOrder(pack, { date: businessDate, lines: linesForTax, serviceChargeBasisPoints: serviceChargeBp });
  const charge = result.serviceCharge;
  const total = result.totalMinor;
  const ref = input.payment.reference?.trim().toUpperCase() ?? '';
  if (input.payment.method === 'CASH') {
    if (!Number.isSafeInteger(input.payment.tenderedMinor) || (input.payment.tenderedMinor ?? 0) < total) {
      throw new Error('Cash received must cover the full amount');
    }
  } else if (!/^[A-Z0-9]{4,12}$/.test(ref)) {
    throw new Error('Enter the 4 to 12 character approval code from the card terminal');
  }
  if (input.payment.cardLast4 && !/^\d{4}$/.test(input.payment.cardLast4)) {
    throw new Error('Card last four digits must contain exactly four numbers');
  }

  const payments: PosPayment[] = [{
    id: crypto.randomUUID(),
    method: input.payment.method,
    status: 'APPROVED',
    amountMinor: total,
    tenderedMinor: input.payment.method === 'CASH' ? input.payment.tenderedMinor! : null,
    changeMinor: input.payment.method === 'CASH' ? input.payment.tenderedMinor! - total : 0,
    reference: input.payment.method === 'CARD_TERMINAL' ? ref : null,
    cardLast4: input.payment.method === 'CARD_TERMINAL' ? input.payment.cardLast4 ?? null : null,
    takenBy: input.session.staffId,
    takenAt: at,
    shiftId: input.shift.id,
    refundOf: null,
  }];
  const receiptNo = `${input.terminalCode}-${String(input.receiptSequence).padStart(6, '0')}`;
  if (receiptNo.length > 32) throw new Error('Receipt sequence exceeded the supported range; contact a manager before selling');
  const orderLines: PosOrderLine[] = input.lines.map((line, index) => {
    const calculated = result.lines.find((item) => item.id === line.id);
    if (!calculated) throw new Error(`Tax calculation did not return ${line.product.name}`);
    return {
      id: line.id,
      position: index,
      productId: line.product.id,
      variantId: line.variantId,
      name: line.product.name,
      variantName: line.variantName,
      modifiers: line.modifiers,
      quantity: line.quantity,
      unitPriceMinor: productUnitPrice(line),
      priceMode: line.product.priceMode,
      taxCategory: line.product.taxCategory,
      unitCode: line.product.unitCode,
      kitchenStation: line.product.kitchenStation ?? DEFAULT_KITCHEN_STATION,
      note: null,
      lineDiscountMinor: 0,
      taxMinor: calculated.taxMinor,
      totalMinor: calculated.totalMinor,
      sentAt: at,
      voidedAt: null,
      voidReason: null,
    };
  });
  const stations = new Map<string, string[]>();
  for (const line of orderLines) {
    const station = line.kitchenStation ?? DEFAULT_KITCHEN_STATION;
    stations.set(station, [...(stations.get(station) ?? []), line.id]);
  }
  const kitchenTickets = [...stations.entries()].map(([station, lineIds]) => ({
    id: crypto.randomUUID(),
    station,
    number: input.receiptSequence,
    kind: 'NEW' as const,
    status: 'NEW' as const,
    lineIds,
    createdAt: at,
    startedAt: null,
    readyAt: null,
    doneAt: null,
  }));
  const order: PosOrder = {
    id: orderId,
    receiptNo,
    status: 'PAID',
    channel: 'TAKEAWAY',
    tableLabel: null,
    guests: null,
    customerName: null,
    customerPhone: null,
    customerId: null,
    deliveryAddress: null,
    note: null,
    orderDiscount: null,
    netMinor: result.netMinor,
    taxMinor: result.taxMinor,
    totalMinor: result.totalMinor,
    discountMinor: result.discountMinor,
    taxBreakdown: result.breakdown.map((part) => ({
      taxCategory: part.taxCategory,
      rateBasisPoints: part.rateBasisPoints,
      netMinor: part.netMinor,
      taxMinor: part.taxMinor,
    })),
    packVersion: result.packVersion,
    businessDate,
    openedBy: input.session.staffId,
    openedAt: at,
    updatedAt: at,
    version: 1,
    voidReason: null,
    lines: orderLines,
    payments,
    paidAt: at,
    shiftId: input.shift.id,
    kitchenTickets,
    serviceCharge: serviceChargeBp > 0 ? { basisPoints: serviceChargeBp, netMinor: charge?.netMinor ?? 0, taxMinor: charge?.taxMinor ?? 0, totalMinor: charge?.totalMinor ?? 0 } : null,
    promotions: {
      applied: [],
      skipped: [],
      orderDiscountMinor: 0,
      totalDiscountMinor: 0,
      date: businessDate,
      time: new Intl.DateTimeFormat('en-GB', { timeZone: input.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at)),
      weekday: new Date(`${businessDate}T00:00:00Z`).getUTCDay(),
      couponCodes: [],
      excluded: [],
      paused: 'NOT_LOADED',
    },
  };
  const nextShift: PosShift = {
    ...input.shift,
    version: input.shift.version + 1,
    totals: {
      ...input.shift.totals,
      orders: input.shift.totals.orders + 1,
      salesMinor: input.shift.totals.salesMinor + result.totalMinor,
      taxMinor: input.shift.totals.taxMinor + result.taxMinor,
      serviceChargeMinor: (input.shift.totals.serviceChargeMinor ?? 0) + (charge?.totalMinor ?? 0),
      byMethod: {
        ...input.shift.totals.byMethod,
        [input.payment.method]: input.shift.totals.byMethod[input.payment.method] + result.totalMinor,
      },
      expectedCashMinor: input.shift.totals.expectedCashMinor + (input.payment.method === 'CASH' ? result.totalMinor : 0),
    },
  };
  return {
    order,
    nextShift,
    events: [
      event('order.paid', order.id, order, at),
      event('shift.updated', nextShift.id, nextShift, at),
    ],
  };
}

export function amountInputToMinor(value: string): number {
  try {
    return parseToMinor(value, 2);
  } catch {
    throw new Error('Enter a valid amount using up to two decimal places');
  }
}
