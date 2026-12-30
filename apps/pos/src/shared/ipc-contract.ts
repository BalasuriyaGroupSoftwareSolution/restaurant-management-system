import type { BranchMenu, TillFloorPlan, TillReservation } from '@dineflow/shared-types';
import type { KitchenTicketStatus, PosShift } from '@dineflow/shared-types';
import type { KitchenTicketView } from './kitchen.js';
import type { AddLineInput, Approval, InvoiceRequestInput, LoyaltyStatus, MoveItem, NewOrderInput, OrderDiscountInput, OrderResult, OrderSummary, PayInput, PosOrder, VoucherPayInput } from './orders.js';
import type { TillVoucherAnswer } from '@dineflow/shared-types';

/** A voucher check as the Pay screen shows it. */
export type VoucherCheckResult = (TillVoucherAnswer & { mode: 'ONLINE' | 'OFFLINE' }) | { ok: false; reason: 'ERROR'; message: string; voucher: null; overridable: false; mode: 'OFFLINE' };
import type { CustomerDisplayConfig, CustomerDisplayStage, CustomerDisplayStatus } from './customer-display.js';
import type { PrinterConfig } from './printer.js';
import type { GiftVoucherSaleStatus, GiftVoucherVoidResult, LocalVoucherSale, SellGiftVoucherResult, SellVoucherInput } from './voucher-sales.js';
import type { CustomerRecord, CustomerSummary } from '@dineflow/shared-types';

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
  CUSTOMER_SUMMARY: 'pos:customer-summary',
  CUSTOMER_GET: 'pos:customer-get',
  ORDER_LIST_OPEN: 'pos:order-list-open',
  ORDER_GET: 'pos:order-get',
  ORDER_CREATE: 'pos:order-create',
  ORDER_UPDATE_DETAILS: 'pos:order-update-details',
  ORDER_ADD_LINE: 'pos:order-add-line',
  ORDER_UPDATE_LINE: 'pos:order-update-line',
  ORDER_VOID_LINE: 'pos:order-void-line',
  ORDER_LINE_DISCOUNT: 'pos:order-line-discount',
  ORDER_DISCOUNT: 'pos:order-discount',
  ORDER_REMOVE_PROMOTION: 'pos:order-remove-promotion',
  ORDER_RESTORE_PROMOTION: 'pos:order-restore-promotion',
  ORDER_COUPONS: 'pos:order-coupons',
  ORDER_LOYALTY_STATUS: 'pos:order-loyalty-status',
  ORDER_USE_POINTS: 'pos:order-use-points',
  ORDER_USE_REWARD: 'pos:order-use-reward',
  PROMOTION_STATUS: 'pos:promotion-status',
  ORDER_SEND: 'pos:order-send',
  ORDER_VOID: 'pos:order-void',
  ORDER_SPLIT: 'pos:order-split',
  ORDER_JOIN: 'pos:order-join',
  PAY: 'pos:pay',
  PAY_CHECK_CARD: 'pos:pay-check-card',
  VOUCHER_STATUS: 'pos:voucher-status',
  VOUCHER_CHECK: 'pos:voucher-check',
  VOUCHER_PAY: 'pos:voucher-pay',
  REFUND: 'pos:refund',
  LIST_RECENT: 'pos:list-recent',
  PRINT_RECEIPT: 'pos:print-receipt',
  SHIFT_CURRENT: 'pos:shift-current',
  SHIFT_OPEN: 'pos:shift-open',
  SHIFT_CLOSE: 'pos:shift-close',
  SHIFT_CASH: 'pos:shift-cash',
  SHIFT_PRINT: 'pos:shift-print',
  GIFT_SALE_STATUS: 'pos:gift-sale-status',
  GIFT_SALE_LIST: 'pos:gift-sale-list',
  GIFT_SALE_SELL: 'pos:gift-sale-sell',
  GIFT_SALE_ABANDON: 'pos:gift-sale-abandon',
  GIFT_SALE_VOID: 'pos:gift-sale-void',
  PRINTER_GET: 'pos:printer-get',
  PRINTER_SET: 'pos:printer-set',
  PRINTER_TEST: 'pos:printer-test',
  PRINTER_LIST_SYSTEM: 'pos:printer-list-system',
  KITCHEN_LIST: 'pos:kitchen-list',
  KITCHEN_DONE: 'pos:kitchen-done',
  KITCHEN_SET_STATUS: 'pos:kitchen-set-status',
  KITCHEN_REPRINT: 'pos:kitchen-reprint',
  KITCHEN_PRINTERS: 'pos:kitchen-printers',
  KITCHEN_STATIONS: 'pos:kitchen-stations',
  TABLES_PLANS: 'pos:tables-plans',
  TABLES_BOOKINGS: 'pos:tables-bookings',
  KITCHEN_PRINTER_SET: 'pos:kitchen-printer-set',
  KITCHEN_OPEN_WINDOW: 'pos:kitchen-open-window',
  CUSTOMER_DISPLAY_SHOW: 'pos:customer-display-show',
  CUSTOMER_DISPLAY_STATUS: 'pos:customer-display-status',
  CUSTOMER_DISPLAY_SET: 'pos:customer-display-set',
  CUSTOMER_DISPLAY_PREVIEW: 'pos:customer-display-preview',
  INVOICE_REQUEST: 'pos:invoice-request',
  INVOICE_ISSUE: 'pos:invoice-issue',
  INVOICE_DOCUMENTS: 'pos:invoice-documents',
  INVOICE_PRINT: 'pos:invoice-print',
  UPDATE_CHECK: 'pos:update-check',
  UPDATE_INSTALL: 'pos:update-install',
  UPDATE_POSTPONE: 'pos:update-postpone',
  HUB_STATUS: 'pos:hub-status',
  HUB_SET: 'pos:hub-set',
  HUB_PAIR: 'pos:hub-pair',
  HUB_REMOVE: 'pos:hub-remove',
  HUB_CONNECT: 'pos:hub-connect',
  HUB_DISCONNECT: 'pos:hub-disconnect',
  HUB_CLOUD: 'pos:hub-cloud',
  ATTENDANCE_STATUS: 'pos:attendance-status',
  INCOMING_LIST: 'pos:incoming-list',
  INCOMING_ACCEPT: 'pos:incoming-accept',
  INCOMING_REJECT: 'pos:incoming-reject',
  INCOMING_AUTO: 'pos:incoming-auto',
  SALE_ITEMS: 'pos:sale-items',
  SALE_SET: 'pos:sale-set',
  ATTENDANCE_CLOCK: 'pos:attendance-clock',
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
  email?: string | null;
  marketingConsent?: boolean;
}

/** A selected customer's purchase summary, or why it cannot be shown. */
export type CustomerSummaryResult = { ok: true; summary: CustomerSummary } | { ok: false; reason: 'NOT_ALLOWED' | 'NOT_FOUND' };

export type CustomerSaveResult = { ok: true; customer: CustomerRecord; synced: boolean } | { ok: false; message: string };

export type ActionResult = { ok: true } | { ok: false; message: string };

/** An order placed online, on a kiosk or by a waiter, waiting for a till to take it (Phase 6). */
export interface IncomingOrder {
  id: string;
  number: string;
  source: 'ONLINE' | 'KIOSK' | 'WAITER';
  channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  tableLabel: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  deliveryFeeMinor: number;
  note: string | null;
  lines: { productId: string; variantId: string | null; modifierIds: string[]; quantity: number; note: string | null; name: string; variantName: string | null; modifiers: string[]; totalMinor: number }[];
  totalMinor: number;
  /** Service charge in the total. Missing from older clouds. */
  serviceChargeMinor?: number;
  placedAt: string;
  missed: boolean;
  /** Ordered for later (online): when to have it ready. */
  scheduledFor?: string | null;
  /** The signed-in customer's cloud id (online accounts). */
  customerId?: string | null;
  /** A voucher the customer entered; the cloud checked it, the till applies it at payment. */
  voucherCode?: string | null;
  /** Points the signed-in customer asked to use; applied at payment. */
  pointsToRedeem?: number;
  pointsValueMinor?: number;
}

/** `wait`: nothing is wrong, the table is paying; try again in a moment. */
export type IncomingTaken = { ok: true; orderId: string; receiptNo: string } | { ok: false; message: string; wait?: true };

export interface IncomingList {
  enabled: boolean;
  online: boolean;
  /** Waiters' orders go to the kitchen without anyone pressing Take. */
  autoWaiter: boolean;
  orders: IncomingOrder[];
}

export interface SaleItem {
  productId: string;
  name: string;
  category: string;
  soldOut: boolean;
}

/** Someone clocked in on this till. */
export interface OnShiftEntry {
  staffId: string;
  displayName: string;
  clockInAt: string;
}

export type ClockResult =
  | { ok: true; action: 'IN' | 'OUT'; displayName: string; at: string; minutes?: number; note?: string }
  | { ok: false; message: string };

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
    /** The saved customer with this id from the till's copy, or null. */
    get(customerId: string): Promise<CustomerRecord | null>;
    /** Purchase summary for staff with customer.view; from the cloud when online, this till's orders when not. */
    summary(customerId: string): Promise<CustomerSummaryResult>;
  };
  updates: {
    check(): Promise<ActionResult>;
    install(): Promise<ActionResult>;
    /** Manager only: move the automatic install of a normal update back by a day (at most 3 days). */
    postpone(): Promise<ActionResult>;
  };
  /** Branch hub: kitchen screens on the shop Wi-Fi connect to this till. */
  hub: {
    status(): Promise<HubStatus>;
    set(enabled: boolean, port?: number): Promise<ActionResult>;
    /** A six-digit code a screen types in within ten minutes. */
    pairingCode(): Promise<{ ok: true; code: string; expiresAt: string } | { ok: false; message: string }>;
    remove(deviceId: string): Promise<ActionResult>;
    /** Send this till's kitchen tickets to another till that is the hub. */
    connect(address: string, code: string): Promise<ActionResult>;
    disconnect(): Promise<ActionResult>;
    /** Also send kitchen tickets through DineFlow Cloud, for screens paired in the portal. */
    setCloud(enabled: boolean): Promise<ActionResult>;
  };
  soldOut: {
    /** Every item of this branch's menu, with whether it is off sale. */
    items(): Promise<SaleItem[]>;
    /** For the whole branch: tills, waiters, kiosks and the online shop. Needs the internet. */
    set(productId: string, soldOut: boolean): Promise<ActionResult>;
  };
  incoming: {
    /** New orders from the online store, kiosks and waiter phones (asks the cloud each time). */
    list(): Promise<IncomingList>;
    /** Makes the till order, sends it to the kitchen, and tells the cloud. Needs a signed-in person who may take orders. */
    accept(id: string): Promise<IncomingTaken>;
    reject(id: string, reason: string): Promise<ActionResult>;
    /** Managers: take waiters' orders by themselves while someone is signed in. */
    setAutoWaiter(on: boolean): Promise<ActionResult>;
  };
  attendance: {
    /** Whether the plan has attendance, and who is clocked in on this till. */
    status(): Promise<{ enabled: boolean; onShift: OnShiftEntry[] }>;
    /** Clocks the person in, or out if they are in. Needs their PIN; does not sign them in. */
    clock(staffId: string, pin: string): Promise<ClockResult>;
  };
  orders: {
    listOpen(): Promise<OrderSummary[]>;
    /** This branch's floor plans and tables (tables module); empty when there are none. */
    floorPlans(): Promise<TillFloorPlan[]>;
    /** Table bookings from the last check-in that have not ended (reservations module). */
    bookings(): Promise<TillReservation[]>;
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
    /** Moves the chosen items to a new bill for the same table. Answers with this bill; the new one waits in the open orders. */
    splitBill(orderId: string, items: MoveItem[]): Promise<OrderResult>;
    /** Puts another open bill's items onto this one and closes the other. */
    joinBill(orderId: string, otherOrderId: string): Promise<OrderResult>;
    /** Automatic promotions: take one off the order (discount rights or a manager's PIN), or put it back. */
    removePromotion(orderId: string, promotionId: string, approval?: Approval): Promise<OrderResult>;
    restorePromotion(orderId: string, promotionId: string): Promise<OrderResult>;
    setCouponCodes(orderId: string, codes: string[]): Promise<OrderResult>;
    /** The order customer's loyalty points, and how many this order can take. */
    loyaltyStatus(orderId: string): Promise<LoyaltyStatus>;
    /** Use points as a discount on the order; 0 takes them off. */
    usePoints(orderId: string, points: number): Promise<OrderResult>;
    /** Buy a reward from the rewards catalogue with the customer's points (takes off any points already used). */
    useReward(orderId: string, rewardId: string): Promise<OrderResult>;
    /** How many promotions the till has, and whether they are paused (no fresh list for 24 hours). */
    promotionStatus(): Promise<{ count: number; paused: 'STALE' | 'NOT_LOADED' | null; pulledAt: string | null }>;
  };
  payments: {
    pay(orderId: string, input: PayInput): Promise<PayResult>;
    checkCard(orderId: string): Promise<OrderResult>;
    /** Whether this till offers voucher payments (plan feature and the signed-in person's rights). */
    voucherStatus(): Promise<{ enabled: boolean; canRedeem: boolean; pulledAt: string | null }>;
    /** Checks a voucher code against the bill; takes nothing. */
    checkVoucher(orderId: string, code: string): Promise<VoucherCheckResult>;
    /** Pays (part of) the bill with a gift voucher. */
    payVoucher(orderId: string, input: VoucherPayInput): Promise<PayResult>;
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
  /** Gift vouchers sold on the till (online only; the money is owed to the customer, not a sale). */
  giftVouchers: {
    status(): Promise<GiftVoucherSaleStatus>;
    /** This shift's sales, newest first. */
    list(): Promise<LocalVoucherSale[]>;
    sell(input: SellVoucherInput): Promise<SellGiftVoucherResult>;
    /** Gives up on a sale that was never confirmed. */
    abandon(saleId: string): Promise<ActionResult>;
    /** Takes back an untouched sale of this shift (needs refund rights or a manager's PIN). */
    void(saleId: string, reason: string, approval?: Approval): Promise<GiftVoucherVoidResult>;
  };
  kitchen: {
    list(station?: string): Promise<KitchenTicketView[]>;
    done(): Promise<KitchenTicketView[]>;
    setStatus(ticketId: string, status: KitchenTicketStatus): Promise<{ ok: true; ticket: KitchenTicketView } | { ok: false; message: string }>;
    reprint(ticketId: string): Promise<ActionResult>;
    printers(): Promise<Record<string, PrinterConfig>>;
    /** Station names and target minutes set in the cloud. */
    stations(): Promise<{ code: string; name: string; targetMinutes: number }[]>;
    setPrinter(station: string, config: PrinterConfig | { type: 'SAME_AS_MAIN' }): Promise<ActionResult>;
    openWindow(): Promise<void>;
  };
  /** The screen facing the customer on a second monitor. */
  customerDisplay: {
    /** The order now on the till's screen (null = none). The main process decides what the customer may see of it. */
    show(orderId: string | null, stage: CustomerDisplayStage): Promise<void>;
    status(): Promise<CustomerDisplayStatus>;
    /** Managers with settings rights. */
    set(config: CustomerDisplayConfig): Promise<ActionResult>;
    /** Opens the same screen in an ordinary window, to try it with one monitor. */
    preview(): Promise<void>;
  };
  printer: {
    get(): Promise<PrinterConfig>;
    set(config: PrinterConfig): Promise<ActionResult>;
    /** The receipt printer, or a kitchen station's. */
    test(station?: string): Promise<ActionResult>;
    listSystem(): Promise<string[]>;
  };
}

/** The branch hub on this till (kitchen screens on Wi-Fi). */
export interface HubStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  /** This till's addresses on the shop network. */
  addresses: string[];
  error: string | null;
  pairingOpen: boolean;
  devices: { id: string; name: string; kind: 'KDS' | 'TILL' | 'DISPLAY'; createdAt: string; lastSeenAt: string | null }[];
  /** Ids of connected tills that sent tickets in the last two minutes. */
  sending: string[];
  /** Set when this till sends its tickets to another till's hub. */
  forward: { url: string; lastOkAt: string | null; error: string | null } | null;
  /** Sending kitchen tickets through DineFlow Cloud (fallback when the shop network is down). */
  cloud: { enabled: boolean; lastOkAt: string | null; error: string | null };
}
