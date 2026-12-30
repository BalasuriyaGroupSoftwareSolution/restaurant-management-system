import { copyFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { POS_MAX_OFFLINE_HOURS } from '@dineflow/shared-types';
import type { ActionResult, CustomerSummaryResult, HubStatus, IncomingList, IncomingTaken, OnShiftEntry, PosState, SaleItem, SellBlock } from '../../shared/ipc-contract.js';
import { audit, getMeta, openPosDatabase, setMeta, type PosDatabase } from '../db/database.js';
import { CloudClient, CloudRequestError, CloudUnreachableError, DeviceRevokedError, type CustomerInput, type DeviceCredentials } from '../cloud/cloud-client.js';
import { isNewerVersion, PosUpdater } from '../cloud/pos-updater.js';
import { decideAutoInstall, hourIn, nextPostponeUntil, type InstallAttempt } from '../cloud/update-policy.js';
import type { KeyStore } from '../secrets.js';
import { TerminalStore } from './terminal-store.js';
import { CUSTOMER_DISPLAY_OFF, customerView, validCustomerDisplayConfig } from './customer-view.js';
import type { CustomerDisplayConfig, CustomerDisplayStage, CustomerView } from '../../shared/customer-display.js';
import { PinAuth } from './pin-auth.js';
import { saveStaffSnapshot } from './staff-sync.js';
import { BackupService } from './backup.js';
import { MenuSync } from '../cloud/menu-sync.js';
import { CustomerDirectory } from '../cloud/customer-directory.js';
import { localCustomerSummary } from './customer-summary.js';
import { PromotionCache } from './promotion-cache.js';
import { VoucherCache, billLines, offlineAnswer, OVERRIDABLE, type VoucherAnswer } from './vouchers.js';
import { GiftVoucherSales, voucherSlipDoc, type LocalVoucherSale, type SellVoucherInput, type SoldVoucher } from './voucher-sales.js';
import { parseCode } from '@dineflow/voucher-core';
import { Permission } from '@dineflow/shared-types';
import { uuidv7 } from '../ids.js';
import { OutboxPusher } from '../cloud/outbox-push.js';
import { POS_TAX_PACKS } from './tax-packs.js';
import { OrderError, OrderService, type OrderContext } from './order-service.js';
import { ShiftService } from './shift-service.js';
import { AttendanceService } from './attendance.js';
import { NoCardProvider, type CardProvider } from './card-provider.js';
import { EscPosPrinter, NetworkPrinter, NoPrinter, validPrinterConfig, type Printer, type PrinterConfig } from '../printing/printers.js';
import { kitchenDoc, receiptDoc, shiftDoc, taxDocumentDoc, type PrintDoc } from '../printing/receipt.js';
import type { DrawPaper } from '../printing/escpos.js';
import { toHtml } from '../printing/receipt-html.js';
import type { Approval, InvoiceRequestInput, PayInput, PosOrder, TaxDocumentView, VoucherPayInput } from '../../shared/orders.js';
import type { InvoiceOutcome } from '../../shared/ipc-contract.js';
import { HubDevices, type HubDevice } from '../hub/hub-devices.js';
import { HubServer, lanAddresses } from '../hub/hub-server.js';
import { HubForwarder, lanSender, type ForwardTarget, type TicketSend } from '../hub/hub-relay.js';
import { DEFAULT_KITCHEN_STATION, type BranchMenu, type CustomerRecord, type TillFloorPlan, type TillReservation } from '@dineflow/shared-types';

const HOUR_MS = 3_600_000;

export interface PosServiceOptions {
  dbFile: string;
  backupDir: string;
  keys: KeyStore;
  cloud?: CloudClient;
  now?: () => number;
  appVersion?: string;
  /** Folder where downloaded POS installers are stored before restart. */
  updateDir?: string;
  /** Test/Electron hooks for launching the verified installer and quitting the app. */
  launchInstaller?: (installerPath: string) => void;
  quitApp?: () => void;
  /** Publisher check for a downloaded installer (null = OK). Set by the Electron main process. */
  verifyInstaller?: (installerPath: string) => Promise<string | null>;
  /** Seconds since anyone used this PC's keyboard, mouse or touch screen (Electron powerMonitor). Default: 0 (in use). */
  idleSeconds?: () => number;
  /** fetch used to download installers (tests). Default: global fetch. */
  updateFetch?: typeof fetch;
  /** A card provider connected to DineFlow. Default: none. */
  cards?: CardProvider;
  /** Prints an HTML page on a Windows printer (set by the Electron main process). */
  systemPrint?: (html: string, deviceName: string) => Promise<void>;
  /** Sends ESC/POS bytes to a USB or Bluetooth printer of this device (Android till app). */
  devicePrint?: (id: string, bytes: Buffer) => Promise<void>;
  /** Draws a page for thermal printers, for text they have no letters for (Sinhala, Tamil). */
  drawPaper?: DrawPaper;
  /** How long a payment waits for the cloud to issue a requested tax invoice before printing a receipt instead. Default 10 s. */
  invoiceWaitMs?: number;
}

/** What a payment returns to the screen: the order, and whether the receipt printed. */
export interface PayOutcome {
  order: PosOrder;
  printed: boolean;
  printMessage: string | null;
  /** Set when the customer asked for a tax invoice (Stage 10). */
  invoice: InvoiceOutcome | null;
}

/**
 * Everything the till's main process does in Stage 4: pairing, offline PIN
 * sign-in, the 72-hour check-in rule, disabled-device handling, and backups.
 * Selling (Stage 6) asks `state().canSell` before every sale.
 */
/** Port the branch hub listens on unless a manager picks another. */
export const HUB_PORT = 7420;
/** A kitchen ticket that could not print is tried again for this long. After that the food is out or the kitchen has asked. */
const PRINT_AGAIN_FOR_MS = 30 * 60_000;

export class PosService {
  private db: PosDatabase;
  private terminals: TerminalStore;
  private auth: PinAuth;
  private menus: MenuSync;
  private customers: CustomerDirectory;
  private promotions: PromotionCache;
  private vouchers: VoucherCache;
  private giftSales!: GiftVoucherSales;
  private outbox: OutboxPusher;
  private orderService: OrderService;
  private shiftService: ShiftService;
  private readonly backups: BackupService;
  private readonly updater: PosUpdater;
  private readonly cloud: CloudClient;
  private readonly now: () => number;
  private online = false;
  private readonly hubDevices: HubDevices;
  private readonly hub: HubServer;
  private readonly forwarder: HubForwarder;
  private readonly cloudKitchen: HubForwarder;
  /** What the customer's screen shows now. */
  private showing: { orderId: string | null; stage: CustomerDisplayStage } = { orderId: null, stage: 'ORDER' };
  /** Kitchen tickets on their way to a printer, so none prints twice at once. */
  private readonly printing = new Set<string>();
  /** Kitchen tickets whose printer did not answer, and since when. */
  private readonly unprinted = new Map<string, number>();

  constructor(private readonly options: PosServiceOptions) {
    this.now = options.now ?? Date.now;
    this.cloud = options.cloud ?? new CloudClient();
    this.backups = new BackupService(options.backupDir, () => new Date(this.now()));
    this.updater = new PosUpdater({
      updateDir: options.updateDir ?? join(dirname(options.dbFile), 'updates'),
      currentVersion: options.appVersion ?? '0.0.0',
      cloud: this.cloud,
      now: this.now,
      launchInstaller: options.launchInstaller,
      quitApp: options.quitApp,
      verifyInstaller: options.verifyInstaller,
      fetchImpl: options.updateFetch,
    });
    this.db = openPosDatabase(options.dbFile, options.keys.databaseKey());
    this.terminals = new TerminalStore(this.db, options.keys);
    this.auth = new PinAuth(this.db, this.now);
    this.menus = new MenuSync(this.db, this.cloud);
    this.customers = new CustomerDirectory(this.db, this.cloud, this.now);
    this.promotions = new PromotionCache(this.db, this.cloud);
    this.vouchers = new VoucherCache(this.db, this.cloud);
    this.giftSales = this.makeGiftSales();
    this.outbox = new OutboxPusher(this.db, this.cloud, this.now);
    this.orderService = this.makeOrders();
    this.shiftService = this.makeShifts();
    // Branch hub: screens are kept in the till database, so they survive a restart (and a restore).
    this.hubDevices = new HubDevices(
      {
        load: () => JSON.parse(getMeta(this.db, 'hub_devices') ?? '[]') as HubDevice[],
        save: (devices) => setMeta(this.db, 'hub_devices', JSON.stringify(devices)),
      },
      this.now,
    );
    this.hub = new HubServer(
      this.hubDevices,
      {
        list: (station) => this.orders.kitchenTickets(station),
        setStatus: (ticketId, status) => this.orders.setTicketStatus(ticketId, status),
        stations: () => this.kitchenStations(),
      },
      this.now,
      undefined,
      () => this.customerView(this.showing.orderId, this.showing.stage),
    );
    // Another till can be the hub: this one then sends its kitchen tickets there.
    this.forwarder = new HubForwarder(
      () => {
        const target = this.forwardTarget();
        return target ? lanSender(target) : null;
      },
      () => this.orders.kitchenTickets(),
      (ticketId, status) => void this.orders.setTicketStatus(ticketId, status),
      this.now,
    );
    // Fallback: kitchen screens that read through DineFlow Cloud when the shop network is down.
    this.cloudKitchen = new HubForwarder(
      () => this.cloudKitchenSender(),
      () => this.orders.kitchenTickets(),
      (ticketId, status) => void this.orders.setTicketStatus(ticketId, status),
      this.now,
    );
    this.noteStartAfterUpdate();
  }

  private cloudKitchenSender(): TicketSend | null {
    const creds = this.terminals.credentials();
    if (!creds || getMeta(this.db, 'kds_cloud') !== '1') return null;
    return async (tickets) => {
      const r = await this.cloud.kitchenTickets(creds, tickets);
      if (!r.enabled) throw new Error('Kitchen display is not part of this restaurant’s plan');
      return r.statuses;
    };
  }

  get database(): PosDatabase {
    return this.db;
  }

  get pin(): PinAuth {
    return this.auth;
  }

  get orders(): OrderService {
    return this.orderService;
  }

  get shifts(): ShiftService {
    return this.shiftService;
  }

  private makeShifts(): ShiftService {
    return new ShiftService(this.db, this.auth, () => this.menus.settings()?.timeZone ?? 'UTC', this.now);
  }

  private makeOrders(): OrderService {
    return new OrderService(this.db, this.auth, () => this.orderContext(), this.now);
  }

  private orderContext(): OrderContext {
    const state = this.state();
    const settings = this.menus.settings();
    const pack = settings ? POS_TAX_PACKS.get(settings.countryCode) : undefined;
    const menu = this.menu();
    if (!state.terminal || !settings || !pack || !menu) {
      return {
        canSell: false,
        blocks: state.blocks.length ? state.blocks : ['MENU_NOT_LOADED'],
      } as unknown as OrderContext;
    }
    return {
      terminalCode: state.terminal.terminalCode,
      timeZone: settings.timeZone,
      pack,
      menu,
      canSell: state.canSell,
      blocks: state.blocks,
      shiftId: this.shiftService?.current()?.id ?? null,
      online: this.online,
      currencyCode: settings.currencyCode,
      cards: this.options.cards ?? new NoCardProvider(),
      branchId: state.terminal.branchId,
      promotions: this.promotions.snapshot(this.now()),
      serviceCharge: settings.serviceCharge ?? null,
    };
  }

  // ---------- payments, receipts, printer (Stage 8) ----------

  /** Takes a payment; when the order is fully paid, prints the receipt (and opens the drawer for cash). */
  async pay(orderId: string, input: PayInput): Promise<PayOutcome> {
    return this.finishPayment(await this.orderService.pay(orderId, input));
  }

  /** Receipt (or tax invoice) once an order is fully paid. */
  private async finishPayment(order: PosOrder): Promise<PayOutcome> {
    if (order.status !== 'PAID') return { order, printed: false, printMessage: null, invoice: null };
    if (order.invoiceRequest) {
      // The cloud issues the tax invoice; give it a few seconds. If it is not back in time
      // (offline, slow), the customer gets a receipt that says the invoice will follow.
      const invoice = await this.issueTaxInvoice(order.id);
      if (invoice.printed) {
        // The tax invoice replaces the receipt; the drawer still opens for cash.
        if (order.payments.some((p) => p.method === 'CASH' && p.status === 'APPROVED')) await this.openDrawer();
        return { order, printed: true, printMessage: null, invoice };
      }
      const printed = await this.printReceipt(order.id);
      return {
        order,
        printed: printed.ok,
        printMessage: printed.ok ? null : (printed.message ?? null),
        invoice,
      };
    }
    const printed = await this.printReceipt(order.id);
    return {
      order,
      printed: printed.ok,
      printMessage: printed.ok ? null : (printed.message ?? null),
      invoice: null,
    };
  }

  // ---------- tax invoices (Stage 10): issued by the cloud, printed here ----------

  /** Records the customer's request for an invoice on the order (null removes it before payment). */
  requestInvoice(orderId: string, input: InvoiceRequestInput | null): PosOrder {
    return this.orderService.requestInvoice(orderId, input);
  }

  /**
   * Sends the sale to the cloud, waits up to `invoiceWaitMs` for the cloud to
   * issue the requested invoice, and prints it if it came back. Never issues
   * anything itself.
   */
  async issueTaxInvoice(orderId: string): Promise<InvoiceOutcome & { printed: boolean; printMessage: string | null }> {
    const waitMs = this.options.invoiceWaitMs ?? 10_000;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<InvoiceOutcome>((resolve) => {
      timeoutHandle = setTimeout(
        () =>
          resolve({
            status: 'WAITING',
            problem: 'DineFlow Cloud did not answer in time',
            documents: this.localDocuments(orderId),
          }),
        waitMs + 2_000,
      );
    });
    let outcome: InvoiceOutcome;
    try {
      outcome = await Promise.race([this.fetchTaxDocuments(orderId, waitMs), timeout]);
    } finally {
      if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    }
    const doc = outcome.documents.find((d) => d.type !== 'CREDIT_NOTE' && d.printCount === 0);
    if (!doc) return { ...outcome, printed: false, printMessage: null };
    const printed = await this.printTaxDocument(doc.id);
    return {
      ...outcome,
      documents: this.localDocuments(orderId),
      printed: printed.ok,
      printMessage: printed.ok ? null : (printed.message ?? null),
    };
  }

  /** Asks the cloud for the documents it issued for a sale, polling while a request is waiting. Keeps them for offline reprints. */
  async fetchTaxDocuments(orderId: string, waitMs = 0): Promise<InvoiceOutcome> {
    const creds = this.terminals.credentials();
    if (!creds)
      return {
        status: 'OFFLINE',
        problem: 'This till is not paired',
        documents: this.localDocuments(orderId),
      };
    // A customer is waiting: send now, even if the regular push is backing off.
    await this.pushOutbox(true);
    const deadline = Date.now() + waitMs;
    for (;;) {
      let answer;
      try {
        answer = await this.cloud.documents(creds, orderId);
        this.online = true;
      } catch (error) {
        if (error instanceof CloudUnreachableError) this.online = false;
        return {
          status: 'OFFLINE',
          problem: describe(error),
          documents: this.localDocuments(orderId),
        };
      }
      const insert = this.db.prepare(`INSERT OR IGNORE INTO tax_documents (id, order_id, type, document_number, body, fetched_at) VALUES (?, ?, ?, ?, ?, ?)`);
      for (const d of answer.documents) insert.run(d.id, orderId, d.type, d.documentNumber, JSON.stringify(d), new Date(this.now()).toISOString());
      // No request in the cloud yet: the sale has not arrived there (still in this till's outbox).
      const status = answer.request?.status ?? 'WAITING';
      if (status !== 'WAITING' || Date.now() >= deadline) {
        return {
          status,
          problem: answer.request?.problem ?? null,
          documents: this.localDocuments(orderId),
        };
      }
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }

  localDocuments(orderId: string): InvoiceOutcome['documents'] {
    const rows = this.db.prepare('SELECT id, type, document_number, print_count FROM tax_documents WHERE order_id = ? ORDER BY fetched_at, rowid').all(orderId) as {
      id: string;
      type: string;
      document_number: string;
      print_count: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      documentNumber: r.document_number,
      printCount: r.print_count,
    }));
  }

  /** Prints a document exactly as the cloud issued it. Reprints say COPY ONLY. */
  async printTaxDocument(documentId: string): Promise<ActionResult> {
    try {
      const row = this.db.prepare('SELECT body, print_count FROM tax_documents WHERE id = ?').get(documentId) as { body: string; print_count: number } | undefined;
      if (!row) return { ok: false, message: 'Document not found on this till' };
      await this.printer().print(taxDocumentDoc(JSON.parse(row.body) as TaxDocumentView, row.print_count > 0));
      this.db.prepare('UPDATE tax_documents SET print_count = print_count + 1 WHERE id = ?').run(documentId);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /** Prints (or reprints) a paid order's receipt. A failed print never undoes the sale. */
  async printReceipt(orderId: string): Promise<ActionResult> {
    try {
      const order = this.orderService.get(orderId);
      if (order.status !== 'PAID' && order.status !== 'REFUNDED') return { ok: false, message: 'Only paid orders have a receipt' };
      const settings = this.menus.settings();
      const pack = settings ? POS_TAX_PACKS.get(settings.countryCode) : undefined;
      if (!settings?.receiptHeader || !pack)
        return {
          ok: false,
          message: 'Connect to DineFlow Cloud once to download the receipt header',
        };
      const count = this.orderService.countPrint(order.id);
      const cashier = this.db.prepare('SELECT display_name AS n FROM staff WHERE id = ?').get(order.payments[0]?.takenBy ?? order.openedBy) as { n: string } | undefined;
      const doc = receiptDoc(order, {
        header: settings.receiptHeader,
        currencyCode: settings.currencyCode,
        taxName: pack.taxName,
        notice: pack.receiptNotice.lines,
        cashierName: cashier?.n ?? '',
        timeZone: settings.timeZone,
        copy: count > 1,
        invoiceToFollow: !!order.invoiceRequest && !this.localDocuments(order.id).some((d) => d.type === 'TAX_INVOICE' || d.type === 'COMMERCIAL_INVOICE'),
      });
      await this.printer().print(doc);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /** Prints the X report (open shift) or the Z report (closed shift). */
  async printShift(shiftId: string): Promise<ActionResult> {
    try {
      const settings = this.menus.settings();
      const terminal = this.terminals.get();
      if (!settings?.receiptHeader || !terminal) return { ok: false, message: 'Connect to DineFlow Cloud once first' };
      const doc: PrintDoc = shiftDoc(this.shiftService.get(shiftId), {
        header: settings.receiptHeader,
        currencyCode: settings.currencyCode,
        timeZone: settings.timeZone,
        tillCode: terminal.terminalCode,
      });
      await this.printer().print(doc);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  async openDrawer(): Promise<ActionResult> {
    try {
      await this.printer().openDrawer();
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  printerConfig(): PrinterConfig {
    const raw = getMeta(this.db, 'printer');
    return raw ? (JSON.parse(raw) as PrinterConfig) : { type: 'NONE' };
  }

  setPrinter(input: unknown): ActionResult {
    if (!this.auth.can('settings.manage'))
      return {
        ok: false,
        message: 'Only a manager with settings permission can change the printer',
      };
    try {
      const config = validPrinterConfig(input);
      setMeta(this.db, 'printer', JSON.stringify(config));
      audit(this.db, 'printer.changed', this.auth.current()?.staffId ?? null, config);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /** The screen facing the customer (second monitor). Off until a manager turns it on. */
  customerDisplayConfig(): CustomerDisplayConfig {
    const raw = getMeta(this.db, 'customer_display');
    return raw ? (JSON.parse(raw) as CustomerDisplayConfig) : CUSTOMER_DISPLAY_OFF;
  }

  setCustomerDisplay(input: unknown): ActionResult {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change the customer display' };
    try {
      const config = validCustomerDisplayConfig(input);
      setMeta(this.db, 'customer_display', JSON.stringify(config));
      audit(this.db, 'customer_display.changed', this.auth.current()?.staffId ?? null, config);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /** What the customer may see of the order on the till (null = welcome screen). */
  customerView(orderId: string | null, stage: CustomerDisplayStage): CustomerView {
    const settings = this.menus.settings();
    let order: PosOrder | null = null;
    try {
      order = orderId === null ? null : this.orders.get(orderId);
    } catch (error) {
      if (!(error instanceof OrderError)) throw error;
    }
    return customerView(order, stage, {
      businessName: settings?.receiptHeader?.businessName ?? null,
      branchName: settings?.receiptHeader?.branchName ?? null,
      currencyCode: settings?.currencyCode ?? '',
    });
  }

  /** The till shows this order now: notes it for customer displays on the shop Wi-Fi. */
  showCustomer(orderId: string | null, stage: CustomerDisplayStage): CustomerView {
    this.showing = { orderId, stage };
    return this.customerView(orderId, stage);
  }

  /** Prints a test page on the receipt printer, or on a kitchen station's printer. */
  async testPrint(station?: string): Promise<ActionResult> {
    try {
      await (station ? this.printerFrom(this.kitchenPrinterFor(station)) : this.printer()).print({
        parts: [{ kind: 'title', text: 'DineFlow' }, { kind: 'center', text: station ? `Printer test: ${station}` : 'Printer test' }, { kind: 'rule' }, { kind: 'text', text: new Date(this.now()).toISOString() }, { kind: 'feed' }],
        openDrawer: false,
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  // ---------- kitchen (Stage 9) ----------

  /**
   * Prints the order's kitchen tickets that have not printed yet, each on its
   * station's printer (or the MAIN station's, if the station has none). A
   * ticket that cannot print still shows on the kitchen screen, marked "not
   * printed", and is tried again (printAgain).
   */
  async printKitchenTickets(orderId: string): Promise<ActionResult> {
    const failures: string[] = [];
    for (const t of this.orderService.get(orderId).kitchenTickets) {
      const problem = await this.printTicket(t.id);
      if (!problem) continue;
      this.unprinted.set(t.id, this.now());
      failures.push(`${t.station}: ${problem}`);
    }
    return failures.length
      ? {
          ok: false,
          message: `Kitchen ticket not printed yet (${failures.join('; ')}). It prints by itself when the printer answers.`,
        }
      : { ok: true };
  }

  /** Prints one kitchen ticket if it still needs it; returns what went wrong, or null. */
  private async printTicket(ticketId: string): Promise<string | null> {
    const view = this.orderService.ticket(ticketId);
    if (view.printed || this.printing.has(ticketId)) return null;
    const config = this.kitchenPrinterFor(view.station);
    if (config.type === 'NONE') return null;
    this.printing.add(ticketId);
    try {
      await this.printerFrom(config).print(kitchenDoc(view, this.menus.settings()?.timeZone ?? 'UTC'));
      this.orderService.countTicketPrint(ticketId);
      return null;
    } catch (error) {
      return describe(error);
    } finally {
      this.printing.delete(ticketId);
    }
  }

  /** Tries the kitchen tickets that could not print again. Runs every few seconds. */
  async printAgain(): Promise<void> {
    for (const [ticketId, since] of [...this.unprinted]) {
      let over = this.now() - since > PRINT_AGAIN_FOR_MS;
      try {
        over ||= this.orderService.ticket(ticketId).status === 'DONE' || !(await this.printTicket(ticketId));
      } catch {
        over = true; // The ticket is gone (a backup was restored).
      }
      if (over) this.unprinted.delete(ticketId);
    }
  }

  async reprintKitchenTicket(ticketId: string): Promise<ActionResult> {
    try {
      const view = this.orderService.ticket(ticketId);
      await this.printerFrom(this.kitchenPrinterFor(view.station)).print(kitchenDoc(view, this.menus.settings()?.timeZone ?? 'UTC', view.printed));
      this.orderService.countTicketPrint(ticketId);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /** Station names and target minutes from the cloud (KDS); empty until the first check-in that sends them. */
  kitchenStations(): { code: string; name: string; targetMinutes: number }[] {
    const raw = getMeta(this.db, 'kitchen_stations');
    return raw ? (JSON.parse(raw) as { code: string; name: string; targetMinutes: number }[]) : [];
  }

  /** This branch's floor plans and tables from the cloud; empty without the tables module. */
  floorPlans(): TillFloorPlan[] {
    const raw = getMeta(this.db, 'floor_plans');
    return raw ? (JSON.parse(raw) as TillFloorPlan[]) : [];
  }

  /** Bookings from the last check-in that have not ended yet. */
  reservations(): TillReservation[] {
    const raw = getMeta(this.db, 'reservations');
    const now = this.now();
    return raw ? (JSON.parse(raw) as TillReservation[]).filter((r) => Date.parse(r.startsAt) + r.durationMinutes * 60_000 > now) : [];
  }

  kitchenPrinters(): Record<string, PrinterConfig> {
    const raw = getMeta(this.db, 'kitchen_printers');
    return raw ? (JSON.parse(raw) as Record<string, PrinterConfig>) : {};
  }

  /** `{ type: 'SAME_AS_MAIN' }` takes away a station's own printer, so it prints with the main kitchen again. */
  setKitchenPrinter(station: string, input: unknown): ActionResult {
    if (!this.auth.can('settings.manage'))
      return {
        ok: false,
        message: 'Only a manager with settings permission can change printers',
      };
    const name = station.trim().toUpperCase();
    if (!/^[A-Z0-9 _-]{1,40}$/.test(name))
      return {
        ok: false,
        message: 'Station name: letters, digits, spaces, - or _',
      };
    try {
      const all = this.kitchenPrinters();
      if ((input as { type?: unknown } | null)?.type === 'SAME_AS_MAIN') delete all[name];
      else all[name] = validPrinterConfig(input);
      setMeta(this.db, 'kitchen_printers', JSON.stringify(all));
      audit(this.db, 'printer.kitchen_changed', this.auth.current()?.staffId ?? null, { station: name, config: all[name] ?? 'SAME_AS_MAIN' });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  private kitchenPrinterFor(station: string): PrinterConfig {
    const all = this.kitchenPrinters();
    return all[station] ?? all[DEFAULT_KITCHEN_STATION] ?? { type: 'NONE' };
  }

  private printer(): Printer {
    return this.printerFrom(this.printerConfig());
  }

  private printerFrom(config: PrinterConfig): Printer {
    if (config.type === 'NETWORK') return new NetworkPrinter(config, this.options.drawPaper);
    if (config.type === 'DEVICE') {
      const send = this.options.devicePrint;
      if (!send) return new NoPrinter();
      return new EscPosPrinter(config.columns, (bytes) => send(config.id, bytes), this.options.drawPaper);
    }
    if (config.type === 'SYSTEM') {
      const print = this.options.systemPrint;
      if (!print) return new NoPrinter();
      return {
        print: (doc) => print(toHtml(doc, config.widthMm), config.deviceName),
        // A Windows driver opens the drawer itself if set to ("open drawer after printing" in the printer's settings).
        openDrawer: () => Promise.resolve(),
      };
    }
    return new NoPrinter();
  }

  close(): void {
    void this.hub.stop();
    this.forwarder.stop();
    this.cloudKitchen.stop();
    this.db.close();
  }

  // ---------- branch hub (kitchen screens on the shop Wi-Fi) ----------

  /** Starts the hub if a manager turned it on. A port already in use is reported in hubStatus, not thrown. */
  async startHub(): Promise<void> {
    if (this.forwardTarget()) this.forwarder.start();
    if (getMeta(this.db, 'kds_cloud') === '1') this.cloudKitchen.start(5000);
    if (getMeta(this.db, 'hub_enabled') !== '1') return;
    try {
      await this.hub.start(Number(getMeta(this.db, 'hub_port') ?? HUB_PORT));
      setMeta(this.db, 'hub_error', null);
    } catch (error) {
      setMeta(this.db, 'hub_error', error instanceof Error ? error.message : String(error));
    }
  }

  hubStatus(): HubStatus {
    return {
      enabled: getMeta(this.db, 'hub_enabled') === '1',
      running: this.hub.running,
      port: this.hub.port ?? Number(getMeta(this.db, 'hub_port') ?? HUB_PORT),
      addresses: lanAddresses(),
      error: getMeta(this.db, 'hub_error'),
      pairingOpen: this.hubDevices.pairingOpen(),
      devices: this.hubDevices.list(),
      sending: this.hub.remote.liveSenders(),
      forward: (() => {
        const t = this.forwardTarget();
        return t ? { url: t.url, lastOkAt: this.forwarder.lastOkAt, error: this.forwarder.lastError } : null;
      })(),
      cloud: { enabled: getMeta(this.db, 'kds_cloud') === '1', lastOkAt: this.cloudKitchen.lastOkAt, error: this.cloudKitchen.lastError },
    };
  }

  private forwardTarget(): ForwardTarget | null {
    const raw = getMeta(this.db, 'hub_forward');
    return raw ? (JSON.parse(raw) as ForwardTarget) : null;
  }

  /**
   * Sends this till's kitchen tickets to the hub till at this address, using
   * a code shown on that till. Kitchen screens there then show and bump them.
   */
  async hubConnect(address: string, code: string): Promise<ActionResult> {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change this' };
    const m = /^(?:https?:\/\/)?([A-Za-z0-9.-]{1,253})(?::(\d{2,5}))?\/?$/.exec(address.trim());
    if (!m) return { ok: false, message: 'Type the hub till address, for example 192.168.1.20:7420' };
    if (!/^\d{6}$/.test(code)) return { ok: false, message: 'The code is six digits' };
    const url = `http://${m[1]}:${m[2] ?? HUB_PORT}`;
    try {
      const res = await fetch(`${url}/hub/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, name: this.terminals.get()?.terminalCode ?? 'Till', kind: 'TILL' }),
        signal: AbortSignal.timeout(5000),
      });
      const body = (await res.json().catch(() => ({}))) as { token?: string; message?: string };
      if (!res.ok || !body.token) return { ok: false, message: body.message ?? `The hub till answered ${res.status}` };
      setMeta(this.db, 'hub_forward', JSON.stringify({ url, token: body.token } satisfies ForwardTarget));
    } catch (error) {
      return { ok: false, message: `Could not reach ${url}: ${error instanceof Error ? error.message : String(error)}` };
    }
    this.forwarder.start();
    return (await this.forwarder.tick()) || !this.forwarder.lastError ? { ok: true } : { ok: false, message: this.forwarder.lastError };
  }

  /** Also sends this till's kitchen tickets through DineFlow Cloud, for kitchen screens paired in the portal. */
  async setKitchenCloud(enabled: boolean): Promise<ActionResult> {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change this' };
    setMeta(this.db, 'kds_cloud', enabled ? '1' : '0');
    if (!enabled) {
      this.cloudKitchen.stop();
      return { ok: true };
    }
    this.cloudKitchen.start(5000);
    return (await this.cloudKitchen.tick()) ? { ok: true } : { ok: false, message: `Turned on, but not reaching DineFlow Cloud yet: ${this.cloudKitchen.lastError ?? 'this till is not paired'}` };
  }

  /** Sends this till's tickets through the cloud now (also runs every few seconds). */
  hubCloudOnce(): Promise<boolean> {
    return this.cloudKitchen.tick();
  }

  /** Sends this till's tickets to the hub till now (also runs every few seconds). */
  hubForwardOnce(): Promise<boolean> {
    return this.forwarder.tick();
  }

  /** Stops sending tickets to the hub till. */
  hubDisconnect(): ActionResult {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change this' };
    this.forwarder.stop();
    setMeta(this.db, 'hub_forward', null);
    return { ok: true };
  }

  /** Turns the hub on or off (managers with settings rights). */
  async setHub(enabled: boolean, port = HUB_PORT): Promise<ActionResult> {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change this' };
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { ok: false, message: 'Port: 1024 to 65535' };
    setMeta(this.db, 'hub_enabled', enabled ? '1' : '0');
    setMeta(this.db, 'hub_port', String(port));
    if (!enabled) {
      await this.hub.stop();
      return { ok: true };
    }
    await this.startHub();
    const error = getMeta(this.db, 'hub_error');
    return error ? { ok: false, message: `Could not start: ${error}` } : { ok: true };
  }

  hubPairingCode(): { ok: true; code: string; expiresAt: string } | { ok: false; message: string } {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can connect screens' };
    if (!this.hub.running) return { ok: false, message: 'Turn kitchen screens on Wi-Fi on first' };
    return { ok: true, ...this.hubDevices.startPairing() };
  }

  hubRemoveDevice(deviceId: string): ActionResult {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can remove screens' };
    if (!this.hubDevices.revoke(deviceId)) return { ok: false, message: 'That screen is not connected' };
    this.hub.remote.drop(deviceId);
    return { ok: true };
  }

  state(): PosState {
    const terminal = this.terminals.get();
    const lastCheckIn = getMeta(this.db, 'last_check_in_at');
    const hoursUntilLock = lastCheckIn ? Math.max(0, POS_MAX_OFFLINE_HOURS - (this.now() - Date.parse(lastCheckIn)) / HOUR_MS) : null;
    const blocks: SellBlock[] = [];
    if (!terminal) blocks.push('NOT_PAIRED');
    if (this.terminals.isRevoked()) blocks.push('DEVICE_REVOKED');
    if (terminal && (hoursUntilLock === null || hoursUntilLock <= 0)) blocks.push('CHECK_IN_OVERDUE');
    if (getMeta(this.db, 'needs_resync') !== null) blocks.push('RESYNC_AFTER_RESTORE');
    const hasStaff =
      (
        this.db.prepare('SELECT count(*) AS n FROM staff').get() as {
          n: number;
        }
      ).n > 0;
    if (terminal && !hasStaff) blocks.push('NO_STAFF_DATA');
    const menuPulledAt = this.menus.pulledAt();
    if (terminal && !menuPulledAt) blocks.push('MENU_NOT_LOADED');
    const settings = this.menus.settings();
    if (settings && POS_TAX_PACKS.get(settings.countryCode)?.version !== settings.taxPackVersion) {
      blocks.push('TAX_RULES_OUT_OF_DATE');
    }
    return {
      paired: terminal !== null,
      terminal,
      lastCheckInAt: lastCheckIn,
      menuPulledAt,
      hoursUntilLock: hoursUntilLock === null ? null : Math.round(hoursUntilLock * 10) / 10,
      online: this.online,
      blocks,
      canSell: blocks.length === 0,
      session: this.auth.current(),
      outbox: this.outbox.counts(),
      cardProvider: this.options.cards?.configured() ?? false,
      currencyCode: settings?.currencyCode ?? null,
      appVersion: this.options.appVersion ?? '0.0.0',
      update: this.updateState(),
    };
  }

  async pair(apiUrlInput: string, pairingCode: string): Promise<ActionResult> {
    if (this.terminals.get() && !this.terminals.isRevoked()) {
      return { ok: false, message: 'This till is already paired' };
    }
    try {
      const apiUrl = CloudClient.normaliseApiUrl(apiUrlInput);
      const code = pairingCode.replace(/[\s-]/g, '').toUpperCase();
      const result = await this.cloud.pair(apiUrl, code, hostname().slice(0, 120));
      this.terminals.save(apiUrl, result);
      audit(this.db, 'terminal.paired', null, {
        terminalId: result.terminalId,
        terminalCode: result.terminalCode,
      });
      return this.checkIn();
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  /**
   * Proves to the cloud that this till is still allowed, and refreshes staff
   * and permissions. Run at start-up and every few minutes while online.
   */
  async checkIn(): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds)
      return {
        ok: false,
        message: this.terminals.isRevoked() ? 'This till was disabled' : 'This till is not paired',
      };
    try {
      const me = await this.cloud.me(creds, this.options.appVersion);
      // Features the plan turns on; an older cloud sends none (then nothing is hidden by it).
      setMeta(this.db, 'features', me.features ? JSON.stringify(me.features) : null);
      // Kept from the last check-in when an older cloud sends none, so the kitchen screen works offline.
      if (me.kitchenStations) setMeta(this.db, 'kitchen_stations', JSON.stringify(me.kitchenStations));
      if (me.floorPlans) setMeta(this.db, 'floor_plans', JSON.stringify(me.floorPlans));
      if (me.reservations) setMeta(this.db, 'reservations', JSON.stringify(me.reservations));
      const snapshot = await this.cloud.staff(creds);
      saveStaffSnapshot(this.db, snapshot);
      setMeta(this.db, 'last_check_in_at', new Date(this.now()).toISOString());
      await this.menus.pull(creds, new Date(this.now()));
      await this.pullPromotions(creds);
      await this.pullVouchers(creds);
      try {
        await this.customers.sync(this.terminals.get()!.tenantId, creds);
      } catch (error) {
        if (error instanceof DeviceRevokedError) throw error;
      }
      try {
        await this.outbox.push(creds, { force: true });
      } catch (error) {
        // A failed upload must not stop the check-in (and so, after 72 hours, selling). It retries on its own.
        if (error instanceof DeviceRevokedError) throw error;
      }
      // Never reuse a receipt number the cloud already has (matters after a backup restore).
      const { lastReceiptSeq } = await this.cloud.syncState(creds);
      if (lastReceiptSeq > Number(getMeta(this.db, 'receipt_seq') ?? '0')) setMeta(this.db, 'receipt_seq', String(lastReceiptSeq));
      // A restored backup may be missing recent changes. Staff, menu and receipt
      // numbers are now fresh and the outbox is sent, so it may sell again.
      if (this.outbox.counts().pending === 0) setMeta(this.db, 'needs_resync', null);
      this.online = true;
      // Check for a newer POS installer in the background without ever blocking check-in.
      void this.updater.checkAndDownload(creds.apiUrl, creds.terminalId);
      return { ok: true };
    } catch (error) {
      if (error instanceof DeviceRevokedError) {
        this.terminals.markRevoked();
        this.auth.signOut();
        audit(this.db, 'terminal.revoked', null);
      }
      if (error instanceof CloudUnreachableError) this.online = false;
      return { ok: false, message: describe(error) };
    }
  }

  async checkForUpdate(): Promise<ActionResult> {
    const terminal = this.terminals.get();
    if (!terminal) return { ok: false, message: 'This till is not paired' };
    return this.updater.checkAndDownload(terminal.apiUrl, terminal.terminalId);
  }

  /** A manager pressed "Install now". Still refused while an order is open. */
  async installUpdate(): Promise<ActionResult> {
    if (this.orderService.listOpen().length > 0) {
      return {
        ok: false,
        message: 'Close or pay open orders before installing the update',
      };
    }
    return this.runInstall('manual');
  }

  /**
   * Runs every minute (main process). Installs a downloaded update by itself
   * when update-policy says the till is free; otherwise does nothing.
   */
  async autoUpdateTick(): Promise<ActionResult | null> {
    this.refreshUpdateSchedule();
    const decision = decideAutoInstall(this.policyInput());
    if (!decision.install) return null;
    return this.runInstall('auto');
  }

  /** A manager pressed "Postpone": the automatic install waits another day (3 days at most; never for a required update). */
  postponeUpdate(): ActionResult {
    const update = this.updater.state();
    if (update.status !== 'READY' || !update.availableVersion) return { ok: false, message: 'No downloaded update is waiting' };
    const ready = this.readyInfo(update.availableVersion);
    const until = nextPostponeUntil({
      mandatory: update.mandatory,
      now: this.now(),
      readySince: Date.parse(ready.since),
      postponedUntil: this.postponedUntil(update.availableVersion),
    });
    if (until === null) {
      return {
        ok: false,
        message: update.mandatory ? 'This update is required and cannot be postponed' : 'This update has already been postponed for the longest allowed (3 days)',
      };
    }
    setMeta(this.db, 'update_postponed', JSON.stringify({ version: update.availableVersion, until: new Date(until).toISOString() }));
    audit(this.db, 'pos.update_postponed', this.auth.current()?.staffId ?? null, {
      version: update.availableVersion,
      until: new Date(until).toISOString(),
    });
    this.refreshUpdateSchedule();
    return { ok: true };
  }

  private async runInstall(trigger: 'auto' | 'manual'): Promise<ActionResult> {
    const version = this.updater.state().availableVersion;
    if (!version) return { ok: false, message: 'No downloaded update is ready to install' };
    // Count the attempt before quitting: if the till starts again on the old version, the install failed.
    const previous = this.installAttempt();
    const attempt: InstallAttempt = {
      version,
      count: previous && previous.version === version ? previous.count + 1 : 1,
      lastAt: new Date(this.now()).toISOString(),
    };
    setMeta(this.db, 'update_attempt', JSON.stringify(attempt));
    audit(this.db, trigger === 'auto' ? 'pos.update_auto_install' : 'pos.update_install', this.auth.current()?.staffId ?? null, {
      version,
      from: this.options.appVersion ?? '0.0.0',
      attempt: attempt.count,
    });
    const result = await this.updater.installReady(() => {
      this.backups.backup(this.db);
    });
    if (!result.ok) {
      audit(this.db, 'pos.update_failed', null, { version, message: result.message });
    }
    return result;
  }

  /** On start-up: if an install was started, record whether it worked. */
  private noteStartAfterUpdate(): void {
    const attempt = this.installAttempt();
    if (!attempt) return;
    const current = this.options.appVersion ?? '0.0.0';
    if (!isNewerVersion(attempt.version, current)) {
      audit(this.db, 'pos.updated', null, { version: current, attempts: attempt.count });
      setMeta(this.db, 'update_attempt', null);
      setMeta(this.db, 'update_postponed', null);
      setMeta(this.db, 'update_ready', null);
    } else {
      audit(this.db, 'pos.update_failed', null, { version: attempt.version, stillOn: current, attempts: attempt.count });
    }
  }

  private installAttempt(): InstallAttempt | null {
    return parseJson<InstallAttempt>(getMeta(this.db, 'update_attempt'));
  }

  /** When this version was first downloaded and verified (the 3-day postpone limit counts from here). */
  private readyInfo(version: string): { version: string; since: string } {
    const saved = parseJson<{ version: string; since: string }>(getMeta(this.db, 'update_ready'));
    if (saved && saved.version === version) return saved;
    const fresh = { version, since: new Date(this.now()).toISOString() };
    setMeta(this.db, 'update_ready', JSON.stringify(fresh));
    return fresh;
  }

  private postponedUntil(version: string): number | null {
    const saved = parseJson<{ version: string; until: string }>(getMeta(this.db, 'update_postponed'));
    return saved && saved.version === version ? Date.parse(saved.until) : null;
  }

  private policyInput() {
    const update = this.updater.state();
    const version = update.status === 'READY' ? update.availableVersion : null;
    return {
      ready: update.status === 'READY',
      version,
      mandatory: update.mandatory,
      now: this.now(),
      openOrders: this.orderService.listOpen().length,
      shiftOpen: this.shiftService.current() !== null,
      idleSeconds: this.options.idleSeconds?.() ?? 0,
      localHour: hourIn(this.menus.settings()?.timeZone ?? 'UTC', this.now()),
      postponedUntil: version ? this.postponedUntil(version) : null,
      attempt: this.installAttempt(),
    };
  }

  /** Works out what a downloaded update is waiting for, for the screen and the tick. */
  private refreshUpdateSchedule(): void {
    const update = this.updater.state();
    if (update.status !== 'READY' || !update.availableVersion) {
      this.updater.setSchedule({ waitingFor: null, postponedUntil: null, canPostponeUntil: null, failedAttempts: 0 });
      return;
    }
    const version = update.availableVersion;
    const ready = this.readyInfo(version);
    const input = this.policyInput();
    const decision = decideAutoInstall(input);
    const until = nextPostponeUntil({
      mandatory: update.mandatory,
      now: input.now,
      readySince: Date.parse(ready.since),
      postponedUntil: input.postponedUntil,
    });
    this.updater.setSchedule({
      waitingFor: decision.install ? null : decision.waitingFor,
      postponedUntil: input.postponedUntil && input.postponedUntil > input.now ? new Date(input.postponedUntil).toISOString() : null,
      canPostponeUntil: until === null ? null : new Date(until).toISOString(),
      failedAttempts: input.attempt && input.attempt.version === version ? input.attempt.count : 0,
    });
  }

  private updateState() {
    this.refreshUpdateSchedule();
    return this.updater.state();
  }

  /** Pulls menu changes only. Runs every 30 seconds while online, so a price change reaches the till within a minute. */
  /** Every item of the branch's menu, and whether it is off sale now. */
  saleItems(): SaleItem[] {
    const terminal = this.terminals.get();
    const all = terminal && this.menus.menu(terminal.branchId, true);
    if (!all) return [];
    const selling = new Set(this.menus.menu(terminal.branchId)!.products.map((p) => p.id));
    const category = new Map(all.categories.map((c) => [c.id, c.name]));
    return all.products.map((p) => ({ productId: p.id, name: p.name, category: category.get(p.categoryId) ?? '', soldOut: !selling.has(p.id) }));
  }

  /**
   * The kitchen ran out of something (or has it again): every till, waiter
   * phone, kiosk and the online shop of this branch follow, so this needs
   * the internet.
   */
  async setSoldOut(productId: string, soldOut: boolean): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    if (!this.auth.can(Permission.ORDER_TAKE)) return { ok: false, message: 'Changing this needs someone who may take orders' };
    try {
      await this.cloud.setSoldOut(creds, productId, soldOut);
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
    audit(this.db, soldOut ? 'menu.sold_out' : 'menu.back_on_sale', this.auth.current()?.staffId ?? null, { productId });
    return this.pullMenu();
  }

  async pullMenu(): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    try {
      await this.menus.pull(creds, new Date(this.now()));
      await this.pullPromotions(creds);
      await this.pullVouchers(creds);
      const terminal = this.terminals.get();
      if (terminal) {
        try {
          await this.customers.sync(terminal.tenantId, creds);
        } catch (error) {
          if (error instanceof DeviceRevokedError) throw error;
        }
      }
      this.online = true;
      return { ok: true };
    } catch (error) {
      if (error instanceof DeviceRevokedError) {
        this.terminals.markRevoked();
        this.auth.signOut();
        audit(this.db, 'terminal.revoked', null);
      }
      if (error instanceof CloudUnreachableError) this.online = false;
      return { ok: false, message: describe(error) };
    }
  }

  /**
   * Refreshes the approved promotions. A failure leaves the last list in
   * place; after 24 hours without a fresh one the till stops applying them.
   */
  private async pullPromotions(creds: DeviceCredentials): Promise<void> {
    try {
      await this.promotions.pull(creds, new Date(this.now()));
    } catch (error) {
      if (error instanceof DeviceRevokedError) throw error;
    }
  }

  private async pullVouchers(creds: DeviceCredentials): Promise<void> {
    try {
      await this.vouchers.pull(creds, new Date(this.now()));
    } catch (error) {
      // An older cloud without vouchers, or a network blip: the old list stays.
      if (error instanceof DeviceRevokedError) throw error;
    }
    await this.giftSales.clearAbandoned(creds);
  }

  // ---------- incoming orders (online store, kiosks, waiter phones) ----------

  private incomingEnabled(): boolean {
    const features = JSON.parse(getMeta(this.db, 'features') ?? 'null') as string[] | null;
    return !!features?.some((f) => f === 'online_ordering.basic' || f === 'kiosk.basic' || f === 'waiter.basic');
  }

  /** Asks the cloud for new orders; empty (and online: false) when it cannot be reached. */
  async incomingOrders(): Promise<IncomingList> {
    const creds = this.terminals.credentials();
    if (!creds || !this.incomingEnabled()) return { enabled: false, online: false, autoWaiter: false, orders: [] };
    const autoWaiter = getMeta(this.db, 'incoming_auto_waiter') === '1';
    try {
      return { enabled: true, online: true, autoWaiter, orders: await this.cloud.incomingOrders(creds) };
    } catch {
      return { enabled: true, online: false, autoWaiter, orders: [] };
    }
  }

  /**
   * Takes an incoming order in: makes the till order with its lines, tells
   * the cloud (which refuses if another till took it first), then sends it
   * to the kitchen, screen and printer. If anything fails before the kitchen,
   * the till order is voided, so nothing is cooked twice.
   *
   * A waiter's next order for a table goes on that table's open bill.
   */
  async acceptIncoming(id: string): Promise<IncomingTaken> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    let made: string | null = null;
    let added: { orderId: string; lineIds: string[] } | null = null;
    try {
      const incoming = (await this.cloud.incomingOrders(creds)).find((o) => o.id === id);
      if (!incoming) return { ok: false, message: 'This order was taken by another till or cancelled' };
      const from = incoming.source === 'ONLINE' ? 'Online' : incoming.source === 'KIOSK' ? 'Kiosk' : 'Waiter';
      const fee = incoming.deliveryFeeMinor ? `, delivery fee ${(incoming.deliveryFeeMinor / 100).toFixed(2)} paid to the driver` : '';
      // What the customer asked for at payment goes first, so it is not cut off.
      const asks = [
        incoming.scheduledFor ? `For ${new Date(incoming.scheduledFor).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '',
        incoming.voucherCode ? `Voucher ${incoming.voucherCode} to apply at payment` : '',
        incoming.pointsToRedeem ? `Use ${incoming.pointsToRedeem} points (${((incoming.pointsValueMinor ?? 0) / 100).toFixed(2)})` : '',
      ].filter(Boolean);
      // A signed-in customer already on this till is attached, so points and history follow the order.
      const known = incoming.customerId ? (this.db.prepare(`SELECT id FROM customer_cache WHERE id = ? AND status = 'ACTIVE'`).get(incoming.customerId) as { id: string } | undefined) : undefined;
      const bill = incoming.source === 'WAITER' ? this.openBillOf(incoming.tableLabel) : null;
      if (bill && this.showing.orderId === bill.id && this.showing.stage === 'PAYING') return { ok: false, wait: true, message: `Table ${incoming.tableLabel} is paying now. Take this order after the payment.` };
      if (bill) added = { orderId: bill.id, lineIds: [] };
      const order = bill ?? this.orders.create({
        channel: incoming.channel,
        tableLabel: incoming.tableLabel,
        customerName: incoming.customerName,
        customerPhone: incoming.customerPhone,
        customerId: known?.id ?? null,
        deliveryAddress: incoming.deliveryAddress,
        note: `${from} ${incoming.number}${asks.length ? `. ${asks.join('. ')}` : ''}${fee}${incoming.note ? `. ${incoming.note}` : ''}`.slice(0, 300),
      });
      if (!bill) made = order.id;
      for (const l of incoming.lines) {
        const after = this.orders.addLine(order.id, { productId: l.productId, variantId: l.variantId, modifierIds: l.modifierIds, quantity: l.quantity, note: l.note });
        // A promotion can add free items of its own; those follow the items they came with.
        const line = after.lines.filter((x) => !x.rewardOf).at(-1);
        if (line) added?.lineIds.push(line.id);
      }
      await this.cloud.acceptIncoming(creds, id, order.id, order.receiptNo);
      this.orders.sendToKitchen(order.id);
      // Not waited for: a printer that is switched off must not hold up the till.
      void this.printKitchenTickets(order.id);
      audit(this.db, 'incoming.accepted', this.auth.current()?.staffId ?? null, { incomingId: id, number: incoming.number, orderId: order.id });
      return { ok: true, orderId: order.id, receiptNo: order.receiptNo };
    } catch (error) {
      if (made) await this.orders.voidOrder(made, 'Online order not taken').catch(() => undefined);
      for (const lineId of added?.lineIds ?? []) await this.orders.voidLine(added!.orderId, lineId, 'Waiter order not taken').catch(() => undefined);
      return { ok: false, message: describe(error) };
    }
  }

  /** The one open, unpaid dine-in bill of a table; null when there is none, or more than one to choose from. */
  private openBillOf(tableLabel: string | null): PosOrder | null {
    if (!tableLabel) return null;
    const open = this.orders.listOpen().filter((o) => o.channel === 'DINE_IN' && o.tableLabel === tableLabel);
    const order = open.length === 1 ? this.orders.get(open[0]!.id) : null;
    return order && order.payments.length === 0 ? order : null;
  }

  setAutoTakeWaiter(on: boolean): ActionResult {
    if (!this.auth.can('settings.manage')) return { ok: false, message: 'Only a manager with settings permission can change this' };
    setMeta(this.db, 'incoming_auto_waiter', on ? '1' : '0');
    audit(this.db, 'incoming.auto_waiter', this.auth.current()?.staffId ?? null, { on });
    return { ok: true };
  }

  async rejectIncoming(id: string, reason: string): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    if (!this.auth.current()) return { ok: false, message: 'Sign in first' };
    if (!reason.trim()) return { ok: false, message: 'Say why, so the customer knows' };
    try {
      await this.cloud.rejectIncoming(creds, id, reason.trim());
      audit(this.db, 'incoming.rejected', this.auth.current()?.staffId ?? null, { incomingId: id, reason });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  // ---------- attendance ----------

  get attendance(): AttendanceService {
    return new AttendanceService(this.db, this.auth, this.now);
  }

  /** Clock in and out shows when the plan has attendance (or anyone is still clocked in). */
  attendanceStatus(): { enabled: boolean; onShift: OnShiftEntry[] } {
    const features = JSON.parse(getMeta(this.db, 'features') ?? 'null') as string[] | null;
    const onShift = this.attendance.onShift();
    return { enabled: !!features?.includes('hr.attendance') || onShift.length > 0, onShift };
  }

  // ---------- vouchers ----------

  /** Whether voucher payments are offered on this till (the plan has them, and the person signed in may take them). */
  voucherStatus(): { enabled: boolean; canRedeem: boolean; pulledAt: string | null } {
    const features = JSON.parse(getMeta(this.db, 'features') ?? 'null') as string[] | null;
    const enabled = features ? features.includes('voucher.basic') : this.vouchers.enabled();
    return { enabled, canRedeem: enabled && this.auth.can(Permission.VOUCHER_REDEEM), pulledAt: this.vouchers.pulledAt() };
  }

  private voucherRequest(order: PosOrder, code: string, override: { staffMemberId: string; reason: string } | null) {
    const category = new Map((this.menu()?.products ?? []).map((p) => [p.id, p.categoryId]));
    return {
      code,
      posOrderId: order.id,
      billTotalMinor: order.totalMinor,
      dueMinor: OrderService.due(order),
      lines: billLines(order, (id) => category.get(id) ?? null),
      customerId: order.customerId ?? null,
      override,
    };
  }

  private offlineCheck(order: PosOrder, code: string, ignore: string | null): VoucherAnswer {
    const state = this.state();
    const req = this.voucherRequest(order, code, null);
    return offlineAnswer(this.vouchers, {
      code,
      order,
      dueMinor: req.dueMinor,
      lines: req.lines,
      branchId: state.terminal?.branchId ?? '',
      terminalId: state.terminal?.terminalId ?? '',
      timeZone: this.menus.settings()?.timeZone ?? 'UTC',
      now: this.now(),
      ignoreRules: ignore,
    });
  }

  /**
   * Checks a voucher for this bill: with the cloud when it can be reached,
   * otherwise against the till's offline copy (by the campaign's offline
   * rules). Nothing is taken.
   */
  async checkVoucher(orderId: string, code: string): Promise<VoucherAnswer> {
    if (!this.voucherStatus().enabled) throw new OrderError('Vouchers are not part of this restaurant’s plan');
    const order = this.orderService.get(orderId);
    const creds = this.terminals.credentials();
    if (creds && this.online) {
      try {
        return { ...(await this.cloud.voucherLookup(creds, this.voucherRequest(order, code, null))), mode: 'ONLINE' };
      } catch (error) {
        if (error instanceof DeviceRevokedError) throw error;
        if (error instanceof CloudRequestError) return { ok: false, reason: 'REFUSED', message: error.message, voucher: null, overridable: false, mode: 'ONLINE' };
        // Unreachable: use the offline rules.
      }
    }
    return this.offlineCheck(order, code, null);
  }

  /**
   * Pays with a gift (stored-value) voucher. Online, the cloud checks it and
   * holds the amount for this bill; offline, the till's copy and the
   * campaign's offline rules decide. A manager's PIN may override one
   * restriction (minimum bill, start date, customer, items), never the
   * balance or whether the voucher is valid.
   */
  async payVoucher(orderId: string, input: VoucherPayInput): Promise<PayOutcome> {
    if (!this.voucherStatus().enabled) throw new OrderError('Vouchers are not part of this restaurant’s plan');
    if (!this.auth.can(Permission.VOUCHER_REDEEM)) throw new OrderError('You do not have permission to take vouchers');
    const parsed = parseCode(input.code);
    if (!parsed.ok) throw new OrderError(parsed.message);
    const code = parsed.code;
    const order = this.orderService.get(orderId);

    let override: { staffMemberId: string; reason: string } | null = null;
    if (input.approval) {
      const reason = (input.overrideReason ?? '').trim();
      if (reason.length < 3) throw new OrderError('Say why the restriction is overridden', true);
      const ok = await this.auth.verifyApprover(input.approval.staffId, input.approval.pin, (st) => st.permissions.includes(Permission.VOUCHER_OVERRIDE));
      if (!ok.ok) throw new OrderError(ok.message, true);
      override = { staffMemberId: input.approval.staffId, reason: reason.slice(0, 200) };
    }

    const creds = this.terminals.credentials();
    let answer: VoucherAnswer | null = null;
    let reservationKey: string | null = null;
    if (creds && this.online) {
      const key = `${order.id}:${uuidv7(this.now())}`.slice(0, 80);
      try {
        const r = await this.cloud.voucherReserve(creds, { ...this.voucherRequest(order, code, override), amountMinor: input.amountMinor ?? 0, idempotencyKey: key });
        answer = { ...r, mode: 'ONLINE' };
        reservationKey = r.ok ? (r.reservationKey ?? key) : null;
      } catch (error) {
        if (error instanceof DeviceRevokedError) throw error;
        if (error instanceof CloudRequestError) throw new OrderError(error.message);
        answer = null; // unreachable: offline rules below
      }
    }
    if (!answer) {
      const first = this.offlineCheck(order, code, null);
      answer = !first.ok && override && OVERRIDABLE.has(first.reason) ? this.offlineCheck(order, code, first.reason) : first;
    }
    if (!answer.ok) throw new OrderError(answer.message, answer.overridable);
    if (answer.kind !== 'STORED_VALUE') {
      if (reservationKey && creds) await this.cloud.voucherRelease(creds, reservationKey).catch(() => undefined);
      throw new OrderError('This is a discount voucher. Add it as a coupon on the order instead of taking it as a payment.');
    }
    const amount = input.amountMinor ? Math.min(input.amountMinor, answer.applyMinor) : answer.applyMinor;
    const voucherId = this.vouchers.find(code)?.entry.id ?? null;
    let saved: PosOrder;
    try {
      saved = this.orderService.takeVoucher(
        orderId,
        { code, voucherId, amountMinor: amount, mode: answer.mode, reservationKey, overrideBy: override?.staffMemberId ?? null, overrideReason: override?.reason ?? null },
        (paymentId) => {
          // Counted against the till's offline copy until the cloud has the order.
          if (voucherId) this.vouchers.addLocalUse(voucherId, orderId, paymentId, amount, new Date(this.now()).toISOString());
        },
      );
    } catch (error) {
      if (reservationKey && creds) await this.cloud.voucherRelease(creds, reservationKey).catch(() => undefined);
      throw error;
    }
    return this.finishPayment(saved);
  }

  /** A refunded or voided order gives its vouchers' value back to the till's offline count. */
  voucherOrderClosed(orderId: string): void {
    this.vouchers.removeLocalUses(orderId);
  }

  // ---------- gift voucher sales (online; the money is owed to the customer, not a sale) ----------

  private makeGiftSales(): GiftVoucherSales {
    return new GiftVoucherSales(this.db, this.cloud, this.auth, {
      credentials: () => this.terminals.credentials(),
      online: () => this.online,
      openShiftId: () => this.shiftService.current()?.id ?? null,
      features: () => JSON.parse(getMeta(this.db, 'features') ?? 'null') as string[] | null,
      now: this.now,
    });
  }

  giftVoucherSaleStatus() {
    return this.giftSales.status();
  }

  giftVoucherSales(): LocalVoucherSale[] {
    const shift = this.shiftService.current();
    return shift ? this.giftSales.list(shift.id) : [];
  }

  /** Sells a gift voucher and prints its slip (opening the drawer for cash). The code is shown on screen too, in case the printer fails. */
  async sellGiftVoucher(input: SellVoucherInput): Promise<SoldVoucher & { printed: boolean; printMessage: string | null }> {
    const sold = await this.giftSales.sell(input);
    const printed = await this.printGiftVoucherSlip(sold);
    return { ...sold, printed: printed.ok, printMessage: printed.ok ? null : (printed.message ?? null) };
  }

  async printGiftVoucherSlip(sold: SoldVoucher): Promise<ActionResult> {
    try {
      const settings = this.menus.settings();
      if (!settings?.receiptHeader) return { ok: false, message: 'Connect to DineFlow Cloud once to download the receipt header' };
      const cashier = this.db.prepare('SELECT display_name AS n FROM staff WHERE id = ?').get(sold.sale.soldBy) as { n: string } | undefined;
      await this.printer().print(voucherSlipDoc(sold, { header: settings.receiptHeader, currencyCode: settings.currencyCode, timeZone: settings.timeZone, cashierName: cashier?.n ?? '' }));
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  abandonGiftVoucherSale(saleId: string): void {
    this.giftSales.abandon(saleId);
  }

  /** Takes back a sale of this shift while the voucher is untouched; opens the drawer to give cash back. */
  async voidGiftVoucherSale(saleId: string, reason: string, approval?: Approval): Promise<LocalVoucherSale> {
    const sale = await this.giftSales.voidSale(saleId, reason, approval);
    if (sale.method === 'CASH') await this.openDrawer();
    return sale;
  }

  /** Whether automatic promotions are on, for the status bar. */
  promotionStatus(): { count: number; paused: 'STALE' | 'NOT_LOADED' | null; pulledAt: string | null } {
    const s = this.promotions.snapshot(this.now());
    return { count: s.definitions.length, paused: s.paused, pulledAt: s.pulledAt };
  }

  searchCustomers(query: string): CustomerRecord[] {
    const terminal = this.terminals.get();
    const countryCode = this.menus.settings()?.countryCode;
    if (!terminal || !countryCode || !this.auth.can('order.take')) return [];
    return this.customers.search(terminal.tenantId, countryCode, query);
  }

  /** One saved customer from this till's copy, for the customer on an order. */
  getCustomer(customerId: string): CustomerRecord | null {
    const terminal = this.terminals.get();
    if (!terminal || !this.auth.can('order.take')) return null;
    return this.customers.byId(terminal.tenantId, customerId);
  }

  /**
   * A selected customer's purchase summary, for staff with customer.view.
   * Online it comes from the cloud (every branch); offline it is worked out
   * from this till's own paid orders, and says so.
   */
  async customerSummary(customerId: string): Promise<CustomerSummaryResult> {
    const terminal = this.terminals.get();
    if (!terminal || !this.auth.can('customer.view')) return { ok: false, reason: 'NOT_ALLOWED' };
    const customer = this.customers.byId(terminal.tenantId, customerId);
    if (!customer) return { ok: false, reason: 'NOT_FOUND' };
    const creds = this.terminals.credentials();
    if (creds && customer.code) {
      try {
        const summary = await this.cloud.customerSummary(creds, customer.id);
        this.online = true;
        // Kept for first-purchase promotions when the till is offline later.
        this.db.prepare('UPDATE customer_cache SET paid_orders = ?, segments = ? WHERE id = ?').run(summary.orders, JSON.stringify(summary.segments ?? []), customer.id);
        return { ok: true, summary };
      } catch (error) {
        if (error instanceof DeviceRevokedError) {
          this.terminals.markRevoked();
          this.auth.signOut();
          audit(this.db, 'terminal.revoked', null);
          return { ok: false, reason: 'NOT_ALLOWED' };
        }
        if (error instanceof CloudUnreachableError) this.online = false;
      }
    }
    return { ok: true, summary: localCustomerSummary(this.db, customer.id) };
  }

  async saveCustomer(input: CustomerInput): Promise<{ customer: CustomerRecord; synced: boolean }> {
    const terminal = this.terminals.get();
    const countryCode = this.menus.settings()?.countryCode;
    if (!terminal || !countryCode) throw new Error('Pair and sync this till before registering customers.');
    if (!this.auth.can('order.take')) throw new Error('Sign in with order permission to register customers.');

    const customer = this.customers.saveLocal(terminal.tenantId, countryCode, input);
    const creds = this.terminals.credentials();
    let synced = false;
    if (creds) {
      try {
        await this.customers.sync(terminal.tenantId, creds);
        synced = true;
      } catch (error) {
        if (error instanceof DeviceRevokedError) {
          this.terminals.markRevoked();
          this.auth.signOut();
          audit(this.db, 'terminal.revoked', null);
        } else if (error instanceof CloudUnreachableError) {
          this.online = false;
        }
      }
    }
    return {
      customer: this.customers.byPhoneNumber(terminal.tenantId, countryCode, customer.phone) ?? customer,
      synced,
    };
  }

  /** Sends saved orders to the cloud. Runs every few seconds; does nothing when there is nothing to send. */
  async pushOutbox(force = false): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    if (this.outbox.counts().pending === 0) return { ok: true };
    try {
      await this.outbox.push(creds, { force });
      this.online = true;
      return { ok: true };
    } catch (error) {
      if (error instanceof DeviceRevokedError) {
        this.terminals.markRevoked();
        this.auth.signOut();
        audit(this.db, 'terminal.revoked', null);
      }
      if (error instanceof CloudUnreachableError) this.online = false;
      return { ok: false, message: describe(error) };
    }
  }

  /** The menu from the local database only. */
  menu(): BranchMenu | null {
    const terminal = this.terminals.get();
    return terminal ? this.menus.menu(terminal.branchId) : null;
  }

  backupNow(): ActionResult {
    try {
      const info = this.backups.backup(this.db);
      audit(this.db, 'backup.created', this.auth.current()?.staffId ?? null, info);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  listBackups() {
    return this.backups.list();
  }

  /**
   * Restores a backup. Takes a safety copy of the current database first.
   * After a restore the till may not sell until it has checked in again.
   */
  restore(name: string): ActionResult {
    try {
      const source = this.backups.resolve(name);
      // Safety copy of the current data first, so a wrong restore can be undone.
      this.backups.backup(this.db);
      this.auth.signOut();
      this.db.close();
      for (const suffix of ['-wal', '-shm']) rmSync(this.options.dbFile + suffix, { force: true });
      copyFileSync(source, this.options.dbFile);
      this.db = openPosDatabase(this.options.dbFile, this.options.keys.databaseKey());
      this.terminals = new TerminalStore(this.db, this.options.keys);
      this.auth = new PinAuth(this.db, this.now);
      this.menus = new MenuSync(this.db, this.cloud);
      this.promotions = new PromotionCache(this.db, this.cloud);
      this.vouchers = new VoucherCache(this.db, this.cloud);
      this.giftSales = this.makeGiftSales();
      this.outbox = new OutboxPusher(this.db, this.cloud, this.now);
      this.orderService = this.makeOrders();
      this.shiftService = this.makeShifts();
      setMeta(this.db, 'needs_resync', new Date(this.now()).toISOString());
      audit(this.db, 'backup.restored', null, { file: name });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof OrderError) return error.message;
  if (error instanceof DeviceRevokedError) return 'This till was disabled in the dashboard. Ask a manager.';
  if (error instanceof CloudUnreachableError) return 'Cannot reach DineFlow Cloud. Check the internet connection.';
  if (error instanceof CloudRequestError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
