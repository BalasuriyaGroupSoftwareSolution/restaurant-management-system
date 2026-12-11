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
  /** Paid, then fully refunded (Stage 8). */
  Refunded: 'REFUNDED',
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
  /**
   * The saved customer this order is for, or null for a walk-in. May be the
   * till's own id for a customer added offline; the cloud then finds the
   * customer by phone. Missing on orders from older tills.
   */
  customerId?: string | null;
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
  /** Payments and refunds, oldest first (Stage 8). A refund has a negative amount. */
  payments: PosPayment[];
  paidAt: string | null;
  /** The till shift the order was paid in. */
  shiftId: string | null;
  /** What the kitchen was asked to make, and how far it got (Stage 9). */
  kitchenTickets: KitchenTicket[];
  /**
   * The customer asked for a VAT tax invoice or an invoice with their name
   * (Stage 10). The till never issues it: the cloud does, once the paid order
   * reaches it. Missing on orders from tills older than Stage 10.
   */
  invoiceRequest?: InvoiceRequest | null;
}

/** A customer's request for an invoice, taken at the till and issued by the cloud. */
export interface InvoiceRequest {
  /** TAX_INVOICE needs the buyer's TIN; COMMERCIAL_INVOICE is for a buyer who is not VAT-registered. */
  kind: 'TAX_INVOICE' | 'COMMERCIAL_INVOICE';
  buyerTin: string | null;
  buyerName: string;
  buyerAddress: string;
  requestedBy: string;
  requestedAt: string;
}

export const KitchenTicketStatus = {
  New: 'NEW',
  Preparing: 'PREPARING',
  Ready: 'READY',
  Done: 'DONE',
} as const;
export type KitchenTicketStatus = (typeof KitchenTicketStatus)[keyof typeof KitchenTicketStatus];

export interface KitchenTicket {
  id: string;
  /** The product's kitchen station (e.g. GRILL, BAR), or MAIN. */
  station: string;
  /** Short number for the day, called out in the kitchen. */
  number: number;
  /** NEW = make these; CANCEL = stop making these (voided after sending). */
  kind: 'NEW' | 'CANCEL';
  status: KitchenTicketStatus;
  lineIds: string[];
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  doneAt: string | null;
}

/** Lines without a kitchen station go to this one. */
export const DEFAULT_KITCHEN_STATION = 'MAIN';

/**
 * How a payment was taken.
 * - CASH
 * - CARD_TERMINAL: on the bank's own card machine. The cashier types the
 *   approval code from the machine's slip. DineFlow only records it.
 * - CARD_INTEGRATED: through a card provider connected to DineFlow. Needs the
 *   internet; APPROVED only when the provider says so.
 */
export const PaymentMethod = {
  Cash: 'CASH',
  CardTerminal: 'CARD_TERMINAL',
  CardIntegrated: 'CARD_INTEGRATED',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export interface PosPayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  /** What this payment covers. Negative for a refund. */
  amountMinor: number;
  /** Cash handed over by the customer (cash only). */
  tenderedMinor: number | null;
  changeMinor: number;
  /** Approval code from the card machine, or the provider's reference. */
  reference: string | null;
  cardLast4: string | null;
  takenBy: string;
  takenAt: string;
  shiftId: string;
  /** For a refund: the payment it reverses. */
  refundOf: string | null;
}

/** A till shift (cash drawer session), as the till sends it to the cloud. */
export interface PosShift {
  id: string;
  status: 'OPEN' | 'CLOSED';
  businessDate: string;
  openedBy: string;
  openedAt: string;
  openingFloatMinor: number;
  closedBy: string | null;
  closedAt: string | null;
  countedCashMinor: number | null;
  expectedCashMinor: number | null;
  varianceMinor: number | null;
  closeNote: string | null;
  version: number;
  movements: { id: string; type: 'PAY_IN' | 'PAY_OUT' | 'NO_SALE'; amountMinor: number; reason: string; by: string; at: string }[];
  totals: ShiftTotals;
}

export interface ShiftTotals {
  orders: number;
  salesMinor: number;
  taxMinor: number;
  discountMinor: number;
  voidedOrders: number;
  refundsMinor: number;
  byMethod: Record<PaymentMethod, number>;
  payInsMinor: number;
  payOutsMinor: number;
  /** Float + cash sales - cash refunds + pay-ins - pay-outs. */
  expectedCashMinor: number;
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
