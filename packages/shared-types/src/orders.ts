/** How the customer receives the order. */
export const OrderChannel = {
  DineIn: 'DINE_IN',
  Takeaway: 'TAKEAWAY',
  Delivery: 'DELIVERY',
} as const;
export type OrderChannel = (typeof OrderChannel)[keyof typeof OrderChannel];

/** Lifecycle of an order on the POS and in the cloud. */
export const OrderStatus = {
  Open: 'OPEN',
  SentToKitchen: 'SENT_TO_KITCHEN',
  Paid: 'PAID',
  Voided: 'VOIDED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/**
 * Payment states. A card payment taken while offline stays PENDING until the
 * payment provider confirms it; the POS must never show it as APPROVED on its own.
 */
export const PaymentStatus = {
  Pending: 'PENDING',
  Approved: 'APPROVED',
  Declined: 'DECLINED',
  Refunded: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

/** An order discount: a percentage (in basis points, 1000 = 10%) or a fixed amount. */
export type OrderDiscountInput = { type: 'PERCENT'; basisPoints: number } | { type: 'AMOUNT'; amountMinor: number } | null;

export interface PosOrderLine {
  id: string;
  position: number;
  productId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  modifiers: { id: string; name: string; priceMinor: number }[];
  quantity: number;
  unitPriceMinor: number;
  priceMode: string;
  taxCategory: string;
  unitCode: string;
  kitchenStation: string | null;
  note: string | null;
  lineDiscountMinor: number;
  taxMinor: number;
  totalMinor: number;
  sentAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

/**
 * An order as the till saved it. The till sends the whole order with every
 * change (Stage 7), and the cloud keeps the one with the highest `version`.
 */
export interface PosOrder {
  id: string;
  receiptNo: string;
  status: OrderStatus;
  channel: OrderChannel;
  tableLabel: string | null;
  guests: number | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  note: string | null;
  orderDiscount: OrderDiscountInput;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  discountMinor: number;
  taxBreakdown: { taxCategory: string; rateBasisPoints: number | null; netMinor: number; taxMinor: number }[];
  packVersion: string;
  businessDate: string;
  openedBy: string;
  openedAt: string;
  updatedAt: string;
  version: number;
  voidReason: string | null;
  lines: PosOrderLine[];
}

/**
 * What the tax engine needs from an order. The till and the cloud both use
 * this, so the cloud's check of a till's totals uses exactly the same input.
 */
export function orderTaxInput(order: PosOrder) {
  return {
    date: order.businessDate,
    orderDiscount: order.orderDiscount,
    lines: order.lines
      .filter((l) => !l.voidedAt)
      .map((l) => ({
        id: l.id,
        quantity: l.quantity,
        unitPriceMinor: l.unitPriceMinor,
        priceMode: l.priceMode as 'INCLUSIVE' | 'EXCLUSIVE',
        taxCategory: l.taxCategory,
        lineDiscountMinor: l.lineDiscountMinor,
      })),
  };
}
