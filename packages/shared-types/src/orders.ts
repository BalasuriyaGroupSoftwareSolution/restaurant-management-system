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
