import { copyFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { POS_MAX_OFFLINE_HOURS } from '@dineflow/shared-types';
import type { ActionResult, PosState, SellBlock } from '../../shared/ipc-contract.js';
import { audit, getMeta, openPosDatabase, setMeta, type PosDatabase } from '../db/database.js';
import { CloudClient, CloudRequestError, CloudUnreachableError, DeviceRevokedError } from '../cloud/cloud-client.js';
import type { KeyStore } from '../secrets.js';
import { TerminalStore } from './terminal-store.js';
import { PinAuth } from './pin-auth.js';
import { saveStaffSnapshot } from './staff-sync.js';
import { BackupService } from './backup.js';
import { MenuSync } from '../cloud/menu-sync.js';
import { OutboxPusher } from '../cloud/outbox-push.js';
import { POS_TAX_PACKS } from './tax-packs.js';
import { OrderService, type OrderContext } from './order-service.js';
import type { BranchMenu } from '@dineflow/shared-types';

const HOUR_MS = 3_600_000;

export interface PosServiceOptions {
  dbFile: string;
  backupDir: string;
  keys: KeyStore;
  cloud?: CloudClient;
  now?: () => number;
  appVersion?: string;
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
  private outbox: OutboxPusher;
  private orderService: OrderService;
  private readonly backups: BackupService;
  private readonly cloud: CloudClient;
  private readonly now: () => number;
  private online = false;

  constructor(private readonly options: PosServiceOptions) {
    this.now = options.now ?? Date.now;
    this.cloud = options.cloud ?? new CloudClient();
    this.backups = new BackupService(options.backupDir, () => new Date(this.now()));
    this.db = openPosDatabase(options.dbFile, options.keys.databaseKey());
    this.terminals = new TerminalStore(this.db, options.keys);
    this.auth = new PinAuth(this.db, this.now);
    this.menus = new MenuSync(this.db, this.cloud);
    this.outbox = new OutboxPusher(this.db, this.cloud, this.now);
    this.orderService = this.makeOrders();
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

  private makeOrders(): OrderService {
    return new OrderService(this.db, this.auth, () => this.orderContext(), this.now);
  }

  private orderContext(): OrderContext {
    const state = this.state();
    const settings = this.menus.settings();
    const pack = settings ? POS_TAX_PACKS.get(settings.countryCode) : undefined;
    const menu = this.menu();
    if (!state.terminal || !settings || !pack || !menu) {
      return { canSell: false, blocks: state.blocks.length ? state.blocks : ['MENU_NOT_LOADED'] } as unknown as OrderContext;
    }
    return {
      terminalCode: state.terminal.terminalCode,
      timeZone: settings.timeZone,
      pack,
      menu,
      canSell: state.canSell,
      blocks: state.blocks,
    };
  }

  close(): void {
    this.db.close();
  }

  state(): PosState {
    const terminal = this.terminals.get();
    const lastCheckIn = getMeta(this.db, 'last_check_in_at');
    const hoursUntilLock = lastCheckIn
      ? Math.max(0, POS_MAX_OFFLINE_HOURS - (this.now() - Date.parse(lastCheckIn)) / HOUR_MS)
      : null;
    const blocks: SellBlock[] = [];
    if (!terminal) blocks.push('NOT_PAIRED');
    if (this.terminals.isRevoked()) blocks.push('DEVICE_REVOKED');
    if (terminal && (hoursUntilLock === null || hoursUntilLock <= 0)) blocks.push('CHECK_IN_OVERDUE');
    if (getMeta(this.db, 'needs_resync') !== null) blocks.push('RESYNC_AFTER_RESTORE');
    const hasStaff = (this.db.prepare('SELECT count(*) AS n FROM staff').get() as { n: number }).n > 0;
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
      appVersion: this.options.appVersion ?? '0.0.0',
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
      audit(this.db, 'terminal.paired', null, { terminalId: result.terminalId, terminalCode: result.terminalCode });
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
    if (!creds) return { ok: false, message: this.terminals.isRevoked() ? 'This till was disabled' : 'This till is not paired' };
    try {
      await this.cloud.me(creds);
      const snapshot = await this.cloud.staff(creds);
      saveStaffSnapshot(this.db, snapshot);
      setMeta(this.db, 'last_check_in_at', new Date(this.now()).toISOString());
      await this.menus.pull(creds, new Date(this.now()));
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

  /** Pulls menu changes only. Runs every 30 seconds while online, so a price change reaches the till within a minute. */
  async pullMenu(): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    try {
      await this.menus.pull(creds, new Date(this.now()));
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

  /** Sends saved orders to the cloud. Runs every few seconds; does nothing when there is nothing to send. */
  async pushOutbox(): Promise<ActionResult> {
    const creds = this.terminals.credentials();
    if (!creds) return { ok: false, message: 'This till is not paired' };
    if (this.outbox.counts().pending === 0) return { ok: true };
    try {
      await this.outbox.push(creds);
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
      setMeta(this.db, 'needs_resync', new Date(this.now()).toISOString());
      audit(this.db, 'backup.restored', null, { file: name });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof DeviceRevokedError) return 'This till was disabled in the dashboard. Ask a manager.';
  if (error instanceof CloudUnreachableError) return 'Cannot reach DineFlow Cloud. Check the internet connection.';
  if (error instanceof CloudRequestError) return error.message;
  return error instanceof Error ? error.message : String(error);
}
