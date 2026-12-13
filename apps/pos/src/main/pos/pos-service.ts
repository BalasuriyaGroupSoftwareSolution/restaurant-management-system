import { copyFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { POS_MAX_OFFLINE_HOURS } from '@dineflow/shared-types';
import type { ActionResult, PosState, SellBlock } from '../../shared/ipc-contract.js';
import { audit, getMeta, openPosDatabase, setMeta, type PosDatabase } from '../db/database.js';
import { CloudClient, CloudRequestError, CloudUnreachableError, DeviceRevokedError, type CustomerInput } from '../cloud/cloud-client.js';
import { isNewerVersion, PosUpdater } from '../cloud/pos-updater.js';
import { decideAutoInstall, hourIn, nextPostponeUntil, type InstallAttempt } from '../cloud/update-policy.js';
import type { KeyStore } from '../secrets.js';
import { TerminalStore } from './terminal-store.js';
import { PinAuth } from './pin-auth.js';
import { saveStaffSnapshot } from './staff-sync.js';
import { BackupService } from './backup.js';
import { MenuSync } from '../cloud/menu-sync.js';
import { CustomerDirectory } from '../cloud/customer-directory.js';
import { OutboxPusher } from '../cloud/outbox-push.js';
import { POS_TAX_PACKS } from './tax-packs.js';
import { OrderError, OrderService, type OrderContext } from './order-service.js';
import { ShiftService } from './shift-service.js';
import { NoCardProvider, type CardProvider } from './card-provider.js';
import { NetworkPrinter, NoPrinter, validPrinterConfig, type Printer, type PrinterConfig } from '../printing/printers.js';
import { kitchenDoc, receiptDoc, shiftDoc, taxDocumentDoc, type PrintDoc } from '../printing/receipt.js';
import { toHtml } from '../printing/receipt-html.js';
import type { InvoiceRequestInput, PayInput, PosOrder, TaxDocumentView } from '../../shared/orders.js';
import type { InvoiceOutcome } from '../../shared/ipc-contract.js';
import { DEFAULT_KITCHEN_STATION, type BranchMenu, type CustomerRecord } from '@dineflow/shared-types';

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
export class PosService {
  private db: PosDatabase;
  private terminals: TerminalStore;
  private auth: PinAuth;
  private menus: MenuSync;
  private customers: CustomerDirectory;
  private outbox: OutboxPusher;
  private orderService: OrderService;
  private shiftService: ShiftService;
  private readonly backups: BackupService;
  private readonly updater: PosUpdater;
  private readonly cloud: CloudClient;
  private readonly now: () => number;
  private online = false;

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
    this.outbox = new OutboxPusher(this.db, this.cloud, this.now);
    this.orderService = this.makeOrders();
    this.shiftService = this.makeShifts();
    this.noteStartAfterUpdate();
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
    };
  }

  // ---------- payments, receipts, printer (Stage 8) ----------

  /** Takes a payment; when the order is fully paid, prints the receipt (and opens the drawer for cash). */
  async pay(orderId: string, input: PayInput): Promise<PayOutcome> {
    const order = await this.orderService.pay(orderId, input);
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
    const outcome = await Promise.race([
      this.fetchTaxDocuments(orderId, waitMs),
      new Promise<InvoiceOutcome>((resolve) =>
        setTimeout(
          () =>
            resolve({
              status: 'WAITING',
              problem: 'DineFlow Cloud did not answer in time',
              documents: this.localDocuments(orderId),
            }),
          waitMs + 2_000,
        ),
      ),
    ]);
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

  async testPrint(): Promise<ActionResult> {
    try {
      await this.printer().print({
        parts: [{ kind: 'title', text: 'DineFlow' }, { kind: 'center', text: 'Printer test' }, { kind: 'rule' }, { kind: 'text', text: new Date(this.now()).toISOString() }, { kind: 'feed' }],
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
   * ticket that cannot print still shows on the kitchen screen, marked "not printed".
   */
  async printKitchenTickets(orderId: string): Promise<ActionResult> {
    const settings = this.menus.settings();
    const failures: string[] = [];
    const order = this.orderService.get(orderId);
    for (const t of order.kitchenTickets) {
      const view = this.orderService.ticket(t.id);
      if (view.printed) continue;
      const config = this.kitchenPrinterFor(t.station);
      if (config.type === 'NONE') continue;
      try {
        await this.printerFrom(config).print(kitchenDoc(view, settings?.timeZone ?? 'UTC'));
        this.orderService.countTicketPrint(t.id);
      } catch (error) {
        failures.push(`${t.station}: ${describe(error)}`);
      }
    }
    return failures.length
      ? {
          ok: false,
          message: `Kitchen ticket not printed (${failures.join('; ')})`,
        }
      : { ok: true };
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

  kitchenPrinters(): Record<string, PrinterConfig> {
    const raw = getMeta(this.db, 'kitchen_printers');
    return raw ? (JSON.parse(raw) as Record<string, PrinterConfig>) : {};
  }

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
      all[name] = validPrinterConfig(input);
      setMeta(this.db, 'kitchen_printers', JSON.stringify(all));
      audit(this.db, 'printer.kitchen_changed', this.auth.current()?.staffId ?? null, { station: name, config: all[name] });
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
    if (config.type === 'NETWORK') return new NetworkPrinter(config);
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
    this.db.close();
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
      await this.cloud.me(creds, this.options.appVersion);
      const snapshot = await this.cloud.staff(creds);
      saveStaffSnapshot(this.db, snapshot);
      setMeta(this.db, 'last_check_in_at', new Date(this.now()).toISOString());
      await this.menus.pull(creds, new Date(this.now()));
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
  async pullMenu(): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    try {
      await this.menus.pull(creds, new Date(this.now()));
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

  searchCustomers(query: string): CustomerRecord[] {
    const terminal = this.terminals.get();
    const countryCode = this.menus.settings()?.countryCode;
    if (!terminal || !countryCode || !this.auth.can('order.take')) return [];
    return this.customers.search(terminal.tenantId, countryCode, query);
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
