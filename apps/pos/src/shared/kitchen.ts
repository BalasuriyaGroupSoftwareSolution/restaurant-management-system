import type { KitchenTicket, OrderChannel } from '@dineflow/shared-types';

/** A ticket as the kitchen screen shows it: with its order and the lines to make. */
export interface KitchenTicketView extends KitchenTicket {
  orderId: string;
  receiptNo: string;
  channel: OrderChannel;
  tableLabel: string | null;
  customerName: string | null;
  printed: boolean;
  lines: { id: string; quantity: number; name: string; variantName: string | null; modifiers: string[]; note: string | null; voided: boolean }[];
}
