/** The /reports/sales answer (Stage 11), shared by Sales reports and the Dashboard. */
export interface SalesReport {
  orders: { paid: number; refunded: number; voided: number; open: number };
  salesMinor: number;
  taxMinor: number;
  netMinor: number;
  discountMinor: number;
  /** Part of the sales, tax included. */
  serviceChargeMinor: number;
  refundsMinor: number;
  averageOrderMinor: number;
  taxMismatches: number;
  byDay: { date: string; orders: number; salesMinor: number; taxMinor: number }[];
  byChannel: { channel: string; orders: number; salesMinor: number }[];
  byHour: { hour: number; orders: number; salesMinor: number }[];
  byPayment: Record<'CASH' | 'CARD_TERMINAL' | 'CARD_INTEGRATED', number>;
  topItems: { name: string; quantity: number; salesMinor: number }[];
  kitchen: { station: string; tickets: number; averageMinutesToReady: number }[];
}

/** A trading day as YYYY-MM-DD in this computer's time zone, n days ago. */
export const dayKey = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA');

export const CHANNEL_TEXT: Record<string, string> = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' };
