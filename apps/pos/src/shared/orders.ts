/** Order shapes shared by the till's main process and its screens (Stage 6). */

export type OrderChannel = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
export type PosOrderStatus = 'OPEN' | 'SENT_TO_KITCHEN' | 'PAID' | 'VOIDED';
export type OrderDiscountInput = { type: 'PERCENT'; basisPoints: number } | { type: 'AMOUNT'; amountMinor: number } | null;

/** Someone with more rights approving an action with their PIN (e.g. a manager for a void). */
export interface Approval {
  staffId: string;
  pin: string;
}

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

export interface PosOrder {
  id: string;
  receiptNo: string;
  status: PosOrderStatus;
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
export type OrderResult = { ok: true; order: PosOrder } | { ok: false; message: string; needsApproval?: boolean };
