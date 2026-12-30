import type { CustomerBridge } from '../shared/customer-display';
import type { DineflowBridge } from '../shared/ipc-contract';

declare global {
  interface Window {
    dineflow: DineflowBridge;
    /** Only in the customer's window, which has no `dineflow`. */
    dineflowCustomer: CustomerBridge;
  }
}

export {};
