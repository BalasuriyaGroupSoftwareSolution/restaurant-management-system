/** The screen that faces the customer (second monitor on the till). */

/** What the till is doing with the order on its screen. */
export type CustomerDisplayStage = 'ORDER' | 'PAYING' | 'PAID';

export interface CustomerViewLine {
  id: string;
  quantity: number;
  name: string;
  /** Size, portion and extras in one line; empty when there are none. */
  detail: string;
  free: boolean;
  /** Menu price for the quantity, before discounts. */
  amountMinor: number;
}

/**
 * Everything the customer's screen may know. It never holds the customer's
 * name, phone or address, staff notes, or voided items: people in the queue
 * can read this screen.
 */
export type CustomerView =
  | { kind: 'IDLE'; businessName: string | null; branchName: string | null }
  | {
      kind: CustomerDisplayStage;
      businessName: string | null;
      branchName: string | null;
      currencyCode: string;
      receiptNo: string;
      lines: CustomerViewLine[];
      itemCount: number;
      /** lines - discountMinor + taxAddedMinor + serviceChargeMinor = totalMinor, always. */
      discountMinor: number;
      /** Only for menus with prices before tax. */
      taxAddedMinor: number;
      serviceChargeMinor: number;
      serviceChargeBasisPoints: number;
      totalMinor: number;
      paidMinor: number;
      dueMinor: number;
      /** Cash handed over and the change to give back (PAID only). */
      cashReceivedMinor: number;
      changeMinor: number;
    };

export interface CustomerDisplayConfig {
  enabled: boolean;
  /** The monitor to use; null = whichever monitor the till is not on. */
  displayId: number | null;
}

export interface CustomerDisplayStatus {
  config: CustomerDisplayConfig;
  /** Monitors connected to this PC now. */
  screens: { id: number; label: string; width: number; height: number; till: boolean }[];
  /** The monitor the customer display is on now; null = not showing. */
  showingOn: number | null;
}

/** Channels between the main process and the customer window. The customer window gets no others. */
export const CUSTOMER_VIEW_GET = 'customer-display:get';
export const CUSTOMER_VIEW_CHANGED = 'customer-display:changed';

/** The API exposed on window.dineflowCustomer in the customer window: read only. */
export interface CustomerBridge {
  getView(): Promise<CustomerView>;
  onView(listener: (view: CustomerView) => void): () => void;
}
