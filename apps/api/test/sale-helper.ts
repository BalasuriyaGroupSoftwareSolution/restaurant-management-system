/** Builds a paid till order the way the POS sends it (tax worked out by the shared engine). */
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';

export interface SaleLine {
  productId: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
}

export function paidSale(n: number, lines: SaleLine[], at: string, extra: Partial<PosOrder> = {}): PosOrder {
  const id = `01938a70-0000-7000-9000-${String(n).padStart(12, '0')}`;
  const base: PosOrder = {
    id,
    receiptNo: `T1-${String(n).padStart(6, '0')}`,
    status: 'PAID',
    channel: 'TAKEAWAY',
    tableLabel: null,
    guests: null,
    customerName: null,
    customerPhone: null,
    deliveryAddress: null,
    note: null,
    orderDiscount: null,
    netMinor: 0,
    taxMinor: 0,
    totalMinor: 0,
    discountMinor: 0,
    taxBreakdown: [],
    packVersion: SRI_LANKA_PACK.version,
    businessDate: at.slice(0, 10),
    openedBy: 'staff0000001',
    openedAt: at,
    updatedAt: at,
    version: 1,
    voidReason: null,
    payments: [],
    paidAt: at,
    shiftId: null,
    kitchenTickets: [],
    lines: lines.map((l, i) => ({
      id: `${id.slice(0, -3)}L${String(i).padStart(2, '0')}`,
      position: i + 1,
      productId: l.productId,
      variantId: null,
      name: l.name,
      variantName: null,
      modifiers: [],
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      priceMode: 'INCLUSIVE',
      taxCategory: 'STANDARD',
      unitCode: 'PLATE',
      kitchenStation: null,
      note: null,
      lineDiscountMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      sentAt: null,
      voidedAt: null,
      voidReason: null,
    })),
    ...extra,
  };
  const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
  return {
    ...base,
    lines: base.lines.map((l, i) => ({ ...l, taxMinor: r.lines[i]!.taxMinor, totalMinor: r.lines[i]!.totalMinor })),
    netMinor: r.netMinor,
    taxMinor: r.taxMinor,
    totalMinor: r.totalMinor,
    serviceCharge: r.serviceCharge ? { basisPoints: r.serviceCharge.basisPoints, netMinor: r.serviceCharge.netMinor, taxMinor: r.serviceCharge.taxMinor, totalMinor: r.serviceCharge.totalMinor } : null,
    payments: [{ id: `${id.slice(0, -3)}P00`, method: 'CASH', status: 'APPROVED', amountMinor: r.totalMinor, tenderedMinor: null, changeMinor: 0, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift', refundOf: null }],
  };
}

export const pushEvents = (orders: PosOrder[], tag: string): SyncPushEvent[] =>
  orders.map((o) => ({ idempotencyKey: `${tag}-${process.pid}-${o.id}`, type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }));
