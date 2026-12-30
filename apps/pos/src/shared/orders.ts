/** Order shapes shared by the till's main process and its screens (Stage 6). */

import type { OrderChannel, OrderStatus as PosOrderStatus, PosOrder } from '@dineflow/shared-types';

// The order itself is shared with the cloud, which receives it in Stage 7.
export type { InvoiceRequest, OrderAppliedPromotion, OrderChannel, OrderDiscountInput, OrderLoyaltyRedemption, OrderPromotions, PosOrder, PosOrderLine, PosPayment, OrderStatus as PosOrderStatus, TaxDocumentView } from '@dineflow/shared-types';

/** What the cashier types when a customer asks for an invoice (Stage 10). */
export interface InvoiceRequestInput {
  kind: 'TAX_INVOICE' | 'COMMERCIAL_INVOICE';
  buyerTin?: string | null;
  buyerName: string;
  buyerAddress: string;
}

/** What the till shows about the order customer's loyalty points (Stage 10). */
export interface LoyaltyStatus {
  /** False: no programme, no customer, not a member, too few points, or the till is out of touch. */
  canUse: boolean;
  reason: string | null;
  points: number;
  tier: string | null;
  pointValueMinor: number;
  minRedeemPoints: number;
  /** Most points this order can take now. */
  maxPoints: number;
  /** Rewards from the rewards catalogue this customer could buy (loyalty v2). Missing on older tills. */
  rewards?: RewardOption[];
}

/** A reward as the till shows it: what it costs, what it takes off this order, and whether it can be used now. */
export interface RewardOption {
  id: string;
  name: string;
  pointsCost: number;
  valueMinor: number;
  usable: boolean;
  reason: string | null;
}

/** Someone with more rights approving an action with their PIN (e.g. a manager for a void). */
export interface Approval {
  staffId: string;
  pin: string;
}

/** One item (or some of its quantity) to move to a new bill. */
export interface MoveItem {
  lineId: string;
  quantity: number;
}

export interface OrderSummary {
  id: string;
  receiptNo: string;
  status: PosOrderStatus;
  channel: OrderChannel;
  tableLabel: string | null;
  customerName: string | null;
  totalMinor: number;
  lineCount: number;
  openedAt: string;
}

export interface NewOrderInput {
  channel: OrderChannel;
  tableLabel?: string | null;
  guests?: number | null;
  customerName?: string | null;
  customerPhone?: string | null;
  /** A saved customer (from the till's customer list). Their name and phone then come from the list. */
  customerId?: string | null;
  deliveryAddress?: string | null;
  note?: string | null;
}

export interface AddLineInput {
  productId: string;
  variantId?: string | null;
  modifierIds?: string[];
  quantity: number;
  note?: string | null;
}

/** Every order action answers with the order as saved, or the reason it was refused. */
export type OrderResult = { ok: true; order: PosOrder; notice?: string } | { ok: false; message: string; needsApproval?: boolean };

/** What the cashier enters to take a payment (Stage 8). */
export type PayInput =
  | { method: 'CASH'; tenderedMinor: number }
  | { method: 'CARD_TERMINAL'; amountMinor: number; reference: string; cardLast4?: string | null }
  | { method: 'CARD_INTEGRATED'; amountMinor: number };

/** What the cashier enters to pay with a voucher (voucher module). */
export interface VoucherPayInput {
  /** As scanned or typed (spaces, dashes and lower case are fine). */
  code: string;
  /** Take less than the voucher allows (split bill). Empty: as much as allowed. */
  amountMinor?: number | null;
  /** A manager's PIN to override one restriction (minimum bill, start date, customer, items). */
  approval?: Approval | null;
  overrideReason?: string | null;
}

/** A voucher the till has checked and may take as a payment. */
export interface VoucherTaken {
  code: string;
  voucherId: string | null;
  amountMinor: number;
  mode: 'ONLINE' | 'OFFLINE';
  reservationKey: string | null;
  overrideBy: string | null;
  overrideReason: string | null;
}
