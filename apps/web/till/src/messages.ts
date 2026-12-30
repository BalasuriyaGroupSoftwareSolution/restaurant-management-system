import type { CustomerView } from '../../../pos/src/shared/customer-display';

/** What the page and the till worker say to each other. */
export type ToWorker =
  | { type: 'start'; appVersion: string; device: DeviceInfo | null }
  | { type: 'call'; id: string; channel: string; args: unknown[] }
  /** Someone touched the screen. */
  | { type: 'active' }
  /** The page finished something the worker asked for. */
  | { type: 'answer'; id: number; value?: unknown; error?: string };

export type FromWorker =
  | { type: 'started' }
  | { type: 'failed'; message: string }
  | { type: 'result'; id: string; value?: unknown; error?: string }
  /** The till changed by itself (signed out when idle, back online). */
  | { type: 'changed' }
  | { type: 'ask'; id: number; what: 'print'; html: string }
  | { type: 'ask'; id: number; what: 'check-update' }
  | { type: 'ask'; id: number; what: 'start-update' }
  /** Something only the Android till app can do. */
  | { type: 'ask'; id: number; what: 'device'; call: string; args: Record<string, unknown> };

/** What the Android till app says about itself. */
export interface DeviceInfo {
  app: 'android';
  version: string;
  model: string;
  /** The tablet has a second screen of its own, facing the customer. */
  secondScreen: boolean;
}
/** A printer plugged into or paired with this tablet. */
export interface DevicePrinter {
  id: string;
  name: string;
}
export type AskDevice = (call: string, args: Record<string, unknown>) => Promise<unknown>;
/** Something from the shop Wi-Fi for the hub. */
export type DeviceEvent = { type: 'hub-request'; request: HubCall };
export interface HubCall {
  id: string;
  method: string;
  url: string;
  ip: string;
  authorization: string;
  body: string;
}

/** The one "printer" a browser has: its own print window. */
export const THIS_DEVICE = 'This device';

/** Calls that only a tablet till has. */
export enum TabletChannel {
  DISPLAY_GET = 'tablet:display-get',
  DISPLAY_CONNECT = 'tablet:display-connect',
  DISPLAY_DISCONNECT = 'tablet:display-disconnect',
  /** From the app only: answers a screen on the shop Wi-Fi. */
  HUB_REQUEST = 'tablet:hub-request',
}

/** The phone or tablet that shows this till's bill to the customer. */
export interface LinkedDisplay {
  token: string | null;
  lastSeenAt: string | null;
  error: string | null;
}

/** Between the till and a customer window of the same browser. The window can only ask for what is on show. */
export const DISPLAY_CHANNEL = 'dineflow-till-customer';
export type BetweenDisplay = { type: 'hello' } | { type: 'view'; view: CustomerView };
