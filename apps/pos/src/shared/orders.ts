/** Order shapes shared by the till's main process and its screens (Stage 6). */

import type { OrderChannel, OrderStatus as PosOrderStatus, PosOrder } from '@dineflow/shared-types';

// The order itself is shared with the cloud, which receives it in Stage 7.
export type { OrderChannel, OrderDiscountInput, PosOrder, PosOrderLine, OrderStatus as PosOrderStatus } from '@dineflow/shared-types';

/** Someone with more rights approving an action with their PIN (e.g. a manager for a void). */
export interface Approval {
  staffId: string;
  pin: string;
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
