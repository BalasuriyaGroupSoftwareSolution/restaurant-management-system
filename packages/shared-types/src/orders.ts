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
  /** A free item the till added for this promotion (Stage 7). It cannot be changed by hand. */
  rewardOf?: string | null;
  /** Automatic promotion discount on this line, on top of any manual line discount. */
  promoDiscountMinor?: number;
}

/** One promotion the till applied to an order. */
export interface OrderAppliedPromotion {
  promotionId: string;
  version: number;
  name: string;
  type: string;
  discountMinor: number;
  orderDiscountMinor: number;
  freeUnits: number;
  times: number;
  couponCode: string | null;
  lines: { lineId: string; units: number; discountMinor: number }[];
}

/**
 * Automatic promotions on an order (Stage 7), as the till worked them out.
 * The cloud runs the same engine on the same moment and flags any difference.
 */
export interface OrderPromotions {
  applied: OrderAppliedPromotion[];
  /** Promotions that looked possible but did not apply, and why (shown to the cashier). */
  skipped: { promotionId: string; name: string; reason: string }[];
  /** Part of the order discount that came from promotions (added to any manual one). */
  orderDiscountMinor: number;
  totalDiscountMinor: number;
  /** The branch-local moment the engine used. */
  date: string;
  time: string;
  weekday: number;
  couponCodes: string[];
  /** Taken off by a manager. */
  excluded: { promotionId: string; by: string; at: string }[];
  /** Why promotions were not applied at all: the till has no fresh promotion list. */
  paused: 'STALE' | 'NOT_LOADED' | null;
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
  /** Automatic promotions (Stage 7). Missing on orders from older tills. */
  promotions?: OrderPromotions | null;
  /** Loyalty points used as a discount on this order (Stage 10). */
  loyalty?: OrderLoyaltyRedemption | null;
  /** Vouchers used on this order (voucher module). Missing on orders from older tills. */
  vouchers?: OrderVoucherUse[] | null;
  /** The service charge on this order. null or missing = none (also on orders from older tills). */
  serviceCharge?: OrderServiceCharge | null;
}

/** A service charge as the tax engine worked it out. Its amounts are part of the order's totals. */
export interface OrderServiceCharge {
  /** The branch's rate when the order was opened (1000 = 10%). */
  basisPoints: number;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
}

/** A branch's service charge: the rate, and the kinds of order it is added to. */
export interface ServiceChargeSettings {
  /** 1000 = 10%; 0 = no service charge. */
  basisPoints: number;
  channels: OrderChannel[];
}

/** Rate for a kind of order; 0 when the branch does not charge it (or the cloud is older and sent no setting). */
export function serviceChargeRate(settings: ServiceChargeSettings | null | undefined, channel: OrderChannel): number {
  return settings && settings.channels.includes(channel) ? settings.basisPoints : 0;
}

/**
 * A voucher used on an order. STORED_VALUE vouchers are also a VOUCHER payment
 * (paymentId); DISCOUNT vouchers are coupon codes the promotion engine uses.
 * The cloud settles the balance once per payment and flags conflicts between
 * offline tills; a sale is never undone by sync.
 */
export interface OrderVoucherUse {
  /** Canonical code (no spaces or dashes in the body). */
  code: string;
  kind: 'DISCOUNT' | 'STORED_VALUE';
  /** STORED_VALUE: the VOUCHER payment. */
  paymentId: string | null;
  /** STORED_VALUE: amount taken. DISCOUNT: 0 (the promotion holds the discount). */
  amountMinor: number;
  /** ONLINE = the cloud checked and held it; OFFLINE = checked against the till's cache. */
  mode: 'ONLINE' | 'OFFLINE';
  /** The cloud hold (online only). */
  reservationKey: string | null;
  appliedAt: string;
  appliedBy: string;
  /** A manager let a restriction be overridden (manager PIN on the till). */
  overrideBy: string | null;
  overrideReason: string | null;
}

/**
 * Points the customer spent on this order. The amount is an order discount,
 * so the tax engine works out tax on what is left. The cloud takes the points
 * off the customer's balance once (the order id is the key) and gives them
 * back on a refund or void.
 */
export interface OrderLoyaltyRedemption {
  customerId: string;
  points: number;
  /** Value of one point when the points were used (minor units). */
  pointValueMinor: number;
  /** Discount given: at most points x pointValueMinor, or a reward's value. */
  amountMinor: number;
  /** Set when the points bought a reward from the rewards catalogue (loyalty v2). */
  rewardId?: string | null;
  rewardName?: string | null;
}

/**
 * A reward from the restaurant's rewards catalogue, as a till needs it
 * (loyalty v2). FREE_ITEM takes the price of one of that product off the
 * bill (it must be on the order); AMOUNT_OFF takes a fixed amount off.
 * Empty branchIds / tierKeys = every branch / every customer.
 */
export interface LoyaltyRewardForTill {
  id: string;
  name: string;
  kind: 'FREE_ITEM' | 'AMOUNT_OFF';
  pointsCost: number;
  productId: string | null;
  amountMinor: number | null;
  branchIds: string[];
  tierKeys: string[];
}

/** The restaurant's loyalty programme as a till needs it (sent with the promotions). */
export interface LoyaltyRules {
  enabled: boolean;
  /** Spend this much (minor units, after discounts) to earn 1 point. */
  spendPerPointMinor: number;
  /** What 1 point is worth when used (minor units). */
  pointValueMinor: number;
  /** Fewest points that can be used at once. */
  minRedeemPoints: number;
  /** At most this share of an order can be paid with points (basis points). */
  maxRedeemBp: number;
  /** Rewards customers can buy with points (Advanced loyalty only). Missing from older clouds. */
  rewards?: LoyaltyRewardForTill[];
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
  /** A gift or corporate voucher with a value (reference = the voucher code). */
  Voucher: 'VOUCHER',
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
  /** Service charge in the sales above, tax included. Missing on older tills. */
  serviceChargeMinor?: number;
  voidedOrders: number;
  refundsMinor: number;
  byMethod: Record<PaymentMethod, number>;
  payInsMinor: number;
  payOutsMinor: number;
  /** Gift vouchers sold on the till (money owed to customers, not sales). Missing on older tills. */
  giftVoucherSales?: { count: number; cashMinor: number; cardMinor: number };
  /** Float + cash sales - cash refunds + pay-ins - pay-outs + gift vouchers sold for cash. */
  expectedCashMinor: number;
}

/**
 * What the tax engine needs from an order. The till and the cloud both use
 * this, so the cloud's check of a till's totals uses exactly the same input.
 */
/**
 * What the tax engine gets for an order. Promotions only add discounts:
 * a line's promotion discount is added to its manual one, and the promotion
 * order discount is added to the manual order discount as one amount. The tax
 * engine stays the only place tax is worked out.
 */
export function orderTaxInput(order: PosOrder) {
  const lines = order.lines
    .filter((l) => !l.voidedAt)
    .map((l) => ({
      id: l.id,
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      priceMode: l.priceMode as 'INCLUSIVE' | 'EXCLUSIVE',
      taxCategory: l.taxCategory,
      lineDiscountMinor: Math.min(l.quantity * l.unitPriceMinor, l.lineDiscountMinor + (l.promoDiscountMinor ?? 0)),
    }));
  // Promotion and loyalty points order discounts are added to the manual one.
  const promoOrder = (order.promotions?.orderDiscountMinor ?? 0) + (order.loyalty?.amountMinor ?? 0);
  let orderDiscount = order.orderDiscount;
  if (promoOrder > 0) {
    const base = lines.reduce((s, l) => s + l.quantity * l.unitPriceMinor - l.lineDiscountMinor, 0);
    const d = order.orderDiscount;
    // Same rounding as the tax engine: half up.
    const manual = !d ? 0 : d.type === 'AMOUNT' ? d.amountMinor : Number((BigInt(base) * BigInt(d.basisPoints) + 5000n) / 10000n);
    orderDiscount = { type: 'AMOUNT', amountMinor: Math.min(base, manual + promoOrder) };
  }
  return { date: order.businessDate, orderDiscount, lines, serviceChargeBasisPoints: order.serviceCharge?.basisPoints ?? 0 };
}

/** A room or area of a branch with its tables, as a till draws it (tables module). Positions are grid cells. */
export interface TillFloorPlan {
  id: string;
  name: string;
  width: number;
  height: number;
  tables: { id: string; label: string; seats: number; shape: 'SQUARE' | 'ROUND' | 'LONG'; x: number; y: number; w: number; h: number }[];
}

/** A table booking in the next few hours, as a till shows it on the Tables view (reservations module). */
export interface TillReservation {
  reference: string;
  guestName: string;
  partySize: number;
  startsAt: string;
  durationMinutes: number;
  tableIds: string[];
  status: 'BOOKED' | 'SEATED';
}

/** How the void reason of a bill starts when its items were joined to another bill: it was not cancelled. */
export const JOINED_REASON = 'Joined to';
