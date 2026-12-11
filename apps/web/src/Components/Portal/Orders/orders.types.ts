import type { Tone } from '../UI/ui';

/** An order as the cloud has it (uploaded by a till), Stage 7. */
export interface CloudOrder {
  id: string;
  receiptNo: string;
  status: string;
  channel: string;
  tableLabel: string | null;
  customerName: string | null;
  totalMinor: number;
  taxMinor: number;
  lineCount: number;
  openedAt: string;
  version: number;
  taxCheck: 'OK' | 'MISMATCH' | 'NOT_CHECKED';
  /** Automatic promotions on the order, checked by the cloud like tax. */
  promoCheck?: 'NONE' | 'OK' | 'MISMATCH' | 'NOT_CHECKED';
  promoDiscountMinor?: number;
  updatedAt: string;
}

export interface CloudShift {
  id: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  openingFloatMinor: number;
  expectedCashMinor: number | null;
  countedCashMinor: number | null;
  varianceMinor: number | null;
  totals: { orders: number; salesMinor: number; byMethod: Record<string, number> };
}

export const ORDER_TONE: Record<string, Tone> = {
  OPEN: 'info',
  SENT: 'info',
  PAID: 'success',
  VOIDED: 'neutral',
  REFUNDED: 'warning',
  PARTIALLY_REFUNDED: 'warning',
};

/** "PARTIALLY_REFUNDED" -> "Partially refunded" */
export const statusText = (s: string) => {
  const t = s.replaceAll('_', ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
