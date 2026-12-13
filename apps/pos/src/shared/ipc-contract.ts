import type { BranchMenu } from '@dineflow/shared-types';
import type { KitchenTicketStatus, PosShift } from '@dineflow/shared-types';
import type { KitchenTicketView } from './kitchen.js';
import type { AddLineInput, Approval, InvoiceRequestInput, NewOrderInput, OrderDiscountInput, OrderResult, OrderSummary, PayInput, PosOrder } from './orders.js';
import type { PrinterConfig } from './printer.js';
import type { CustomerRecord } from '@dineflow/shared-types';

/**
 * The only things the screens (renderer) can ask the main process to do.
 * The renderer has no Node.js, no file system and no network of its own:
 * every request goes through these channels, and the main process checks
 * every argument (see src/main/ipc.ts).
 */
export const IpcChannel = {
  GET_STATE: 'pos:get-state',
  PAIR: 'pos:pair',
  LIST_STAFF: 'pos:list-staff',
  SIGN_IN: 'pos:sign-in',
  SIGN_OUT: 'pos:sign-out',
  CHECK_IN: 'pos:check-in',
  BACKUP_NOW: 'pos:backup-now',
  LIST_BACKUPS: 'pos:list-backups',
  RESTORE_BACKUP: 'pos:restore-backup',
  GET_MENU: 'pos:get-menu',
  PULL_MENU: 'pos:pull-menu',
  CUSTOMER_SEARCH: 'pos:customer-search',
  CUSTOMER_SAVE: 'pos:customer-save',
  ORDER_LIST_OPEN: 'pos:order-list-open',
  ORDER_GET: 'pos:order-get',
  ORDER_CREATE: 'pos:order-create',
  ORDER_UPDATE_DETAILS: 'pos:order-update-details',
  ORDER_ADD_LINE: 'pos:order-add-line',
  ORDER_UPDATE_LINE: 'pos:order-update-line',
  ORDER_VOID_LINE: 'pos:order-void-line',
  ORDER_LINE_DISCOUNT: 'pos:order-line-discount',
  ORDER_DISCOUNT: 'pos:order-discount',
  ORDER_SEND: 'pos:order-send',
  ORDER_VOID: 'pos:order-void',
  PAY: 'pos:pay',
  PAY_CHECK_CARD: 'pos:pay-check-card',
  REFUND: 'pos:refund',
  LIST_RECENT: 'pos:list-recent',
  PRINT_RECEIPT: 'pos:print-receipt',
  SHIFT_CURRENT: 'pos:shift-current',
  SHIFT_OPEN: 'pos:shift-open',
  SHIFT_CLOSE: 'pos:shift-close',
  SHIFT_CASH: 'pos:shift-cash',
  SHIFT_PRINT: 'pos:shift-print',
  PRINTER_GET: 'pos:printer-get',
  PRINTER_SET: 'pos:printer-set',
  PRINTER_TEST: 'pos:printer-test',
  PRINTER_LIST_SYSTEM: 'pos:printer-list-system',
  KITCHEN_LIST: 'pos:kitchen-list',
  KITCHEN_DONE: 'pos:kitchen-done',
  KITCHEN_SET_STATUS: 'pos:kitchen-set-status',
  KITCHEN_REPRINT: 'pos:kitchen-reprint',
  KITCHEN_PRINTERS: 'pos:kitchen-printers',
  KITCHEN_PRINTER_SET: 'pos:kitchen-printer-set',
  KITCHEN_OPEN_WINDOW: 'pos:kitchen-open-window',
  INVOICE_REQUEST: 'pos:invoice-request',
  INVOICE_ISSUE: 'pos:invoice-issue',
  INVOICE_DOCUMENTS: 'pos:invoice-documents',
  INVOICE_PRINT: 'pos:invoice-print',
  UPDATE_CHECK: 'pos:update-check',
  UPDATE_INSTALL: 'pos:update-install',
  UPDATE_POSTPONE: 'pos:update-postpone',
} as const;
export type IpcChannel = (typeof IpcChannel)[keyof typeof IpcChannel];

export type PosUpdateStatus = 'IDLE' | 'CHECKING' | 'AVAILABLE' | 'DOWNLOADING' | 'READY' | 'UP_TO_DATE' | 'ERROR';

export interface PosUpdateState {
  status: PosUpdateStatus;
  availableVersion: string | null;
  releaseNotes: string | null;
  mandatory: boolean;
  downloadedFile: string | null;
  checkedAt: string | null;
  error: string | null;
  /** What a downloaded update is waiting for before the till installs it by itself (null = nothing downloaded). */
  waitingFor: 'NOT_READY' | 'FAILED_TOO_OFTEN' | 'RETRY_LATER' | 'POSTPONED' | 'OPEN_ORDERS' | 'IN_USE' | 'SHIFT_OPEN' | null;
  /** A manager postponed the automatic install until this time. */
  postponedUntil: string | null;
  /** If a manager presses Postpone now, the install moves to this time. null = it cannot be postponed (required, or 3-day limit reached). */
  canPostponeUntil: string | null;
  /** Failed automatic installs of this version so far (it stops trying after 3). */
  failedAttempts: number;
}

/** Why the till may not sell right now. Empty when it may. */
export type SellBlock = 'NOT_PAIRED' | 'DEVICE_REVOKED' | 'CHECK_IN_OVERDUE' | 'RESYNC_AFTER_RESTORE' | 'NO_STAFF_DATA' | 'MENU_NOT_LOADED' | 'TAX_RULES_OUT_OF_DATE';

export interface PosState {
  paired: boolean;
  terminal: {
    terminalId: string;
    terminalCode: string;
    branchId: string;
    tenantId: string;
    apiUrl: string;
  } | null;
  lastCheckInAt: string | null;
  menuPulledAt: string | null;
  /** Hours left before the 72-hour rule stops selling. null if never checked in. */
  hoursUntilLock: number | null;
  online: boolean;
  blocks: SellBlock[];
  canSell: boolean;
  session: StaffSession | null;
  /** Orders saved on this till and not yet in the cloud (Stage 7). */
  outbox: { pending: number; rejected: number; oldestPendingAt: string | null };
  /** Whether a card provider is connected to this till (Stage 8). */
  cardProvider: boolean;
  /** From the cloud's settings; null until the first menu download. */
  currencyCode: string | null;
  appVersion: string;
  update: PosUpdateState;
}

/**
 * Where a customer's invoice request stands (Stage 10). The cloud issues the
 * invoice; OFFLINE means the till could not ask, so a receipt says it will follow.
 */
export interface InvoiceOutcome {
  status: 'ISSUED' | 'WAITING' | 'BLOCKED' | 'CANCELLED' | 'OFFLINE';
  problem: string | null;
  documents: {
    id: string;
    type: string;
    documentNumber: string;
    printCount: number;
  }[];
}
export type InvoiceResult =
  | (InvoiceOutcome & {
      ok: true;
      printed: boolean;
      printMessage: string | null;
    })
  | { ok: false; message: string };

export type PayResult =
  | {
      ok: true;
      order: PosOrder;
      printed: boolean;
      printMessage: string | null;
      invoice: InvoiceOutcome | null;
    }
  | { ok: false; message: string; needsApproval?: boolean };
export type ShiftResult = { ok: true; shift: PosShift } | { ok: false; message: string; needsApproval?: boolean };
export type { PrinterConfig, KitchenTicketView };

export interface StaffSession {
  staffId: string;
  displayName: string;
  role: string;
  permissions: string[];
  maxDiscountPercent: number;
  signedInAt: string;
}

export interface StaffTile {
  id: string;
  displayName: string;
  role: string;
  hasPin: boolean;
  lockedUntil: string | null;
}

export type SignInResult = { ok: true; session: StaffSession } | { ok: false; reason: 'WRONG_PIN'; attemptsLeft: number } | { ok: false; reason: 'LOCKED'; lockedUntil: string } | { ok: false; reason: 'NO_PIN' | 'UNKNOWN_STAFF' };

export interface BackupInfo {
  file: string;
  createdAt: string;
  bytes: number;
}

export interface CustomerRegistrationInput {
  name: string;
  phone: string;
  deliveryAddress?: string | null;
}

export type CustomerSaveResult = { ok: true; customer: CustomerRecord; synced: boolean } | { ok: false; message: string };

export type ActionResult = { ok: true } | { ok: false; message: string };

/** The API exposed on window.dineflow by the preload script. */
export interface DineflowBridge {
  getState(): Promise<PosState>;
  pair(apiUrl: string, pairingCode: string): Promise<ActionResult>;
  listStaff(): Promise<StaffTile[]>;
  signIn(staffId: string, pin: string): Promise<SignInResult>;
  signOut(): Promise<void>;
  checkIn(): Promise<ActionResult>;
  backupNow(): Promise<ActionResult>;
  listBackups(): Promise<BackupInfo[]>;
  restoreBackup(file: string): Promise<ActionResult>;
  getMenu(): Promise<BranchMenu | null>;
  pullMenu(): Promise<ActionResult>;
  customers: {
    search(query: string): Promise<CustomerRecord[]>;
    save(input: CustomerRegistrationInput): Promise<CustomerSaveResult>;
  };
  updates: {
    check(): Promise<ActionResult>;
    install(): Promise<ActionResult>;
    /** Manager only: move the automatic install of a normal update back by a day (at most 3 days). */
    postpone(): Promise<ActionResult>;
  };
  orders: {
    listOpen(): Promise<OrderSummary[]>;
    get(orderId: string): Promise<PosOrder | null>;
    create(input: NewOrderInput): Promise<OrderResult>;
    updateDetails(orderId: string, input: NewOrderInput): Promise<OrderResult>;
    addLine(orderId: string, input: AddLineInput): Promise<OrderResult>;
    updateLine(orderId: string, lineId: string, changes: { quantity?: number; note?: string | null }): Promise<OrderResult>;
    voidLine(orderId: string, lineId: string, reason: string, approval?: Approval): Promise<OrderResult>;
    setLineDiscount(orderId: string, lineId: string, amountMinor: number, approval?: Approval): Promise<OrderResult>;
    setOrderDiscount(orderId: string, discount: OrderDiscountInput, approval?: Approval): Promise<OrderResult>;
    sendToKitchen(orderId: string): Promise<OrderResult>;
    voidOrder(orderId: string, reason: string, approval?: Approval): Promise<OrderResult>;
  };
  payments: {
    pay(orderId: string, input: PayInput): Promise<PayResult>;
    checkCard(orderId: string): Promise<OrderResult>;
    refund(orderId: string, reason: string, approval?: Approval): Promise<OrderResult>;
    listRecent(): Promise<OrderSummary[]>;
    printReceipt(orderId: string): Promise<ActionResult>;
    /** Stage 10: record (or remove, with null) the customer's invoice request. */
    requestInvoice(orderId: string, input: InvoiceRequestInput | null): Promise<OrderResult>;
    /** Stage 10: ask the cloud for the requested invoice and print it. */
    issueInvoice(orderId: string): Promise<InvoiceResult>;
    documents(orderId: string): Promise<InvoiceOutcome>;
    printDocument(documentId: string): Promise<ActionResult>;
  };
  shifts: {
    current(): Promise<PosShift | null>;
    open(openingFloatMinor: number): Promise<ShiftResult>;
    close(countedCashMinor: number, note: string | null): Promise<ShiftResult>;
    cash(type: 'PAY_IN' | 'PAY_OUT' | 'NO_SALE', amountMinor: number, reason: string, approval?: Approval): Promise<ShiftResult>;
    print(shiftId: string): Promise<ActionResult>;
  };
  kitchen: {
    list(station?: string): Promise<KitchenTicketView[]>;
    done(): Promise<KitchenTicketView[]>;
    setStatus(ticketId: string, status: KitchenTicketStatus): Promise<{ ok: true; ticket: KitchenTicketView } | { ok: false; message: string }>;
    reprint(ticketId: string): Promise<ActionResult>;
    printers(): Promise<Record<string, PrinterConfig>>;
    setPrinter(station: string, config: PrinterConfig): Promise<ActionResult>;
    openWindow(): Promise<void>;
  };
  printer: {
    get(): Promise<PrinterConfig>;
    set(config: PrinterConfig): Promise<ActionResult>;
    test(): Promise<ActionResult>;
    listSystem(): Promise<string[]>;
  };
}
