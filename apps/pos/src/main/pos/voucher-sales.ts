import { formatMinor } from '@dineflow/tax-core';
import { Permission, type ReceiptHeader, type TillVoucherSale, type TillVoucherSaleCampaign } from '@dineflow/shared-types';
import { audit, getMeta, type PosDatabase } from '../db/database.js';
import { CloudRequestError, DeviceRevokedError, type CloudClient } from '../cloud/cloud-client.js';
import type { DeviceCredentials } from '../cloud/cloud-client.js';
import { uuidv7 } from '../ids.js';
import { localTime, type DocPart, type PrintDoc } from '../printing/receipt.js';
import type { PinAuth } from './pin-auth.js';
import { OrderError } from './order-service.js';
import type { Approval } from '../../shared/orders.js';
import type { GiftVoucherSaleStatus, LocalVoucherSale, SellVoucherInput, SoldVoucher } from '../../shared/voucher-sales.js';

export type { LocalVoucherSale, SellVoucherInput, SoldVoucher };

interface Row {
  id: string;
  shift_id: string;
  campaign_id: string;
  campaign_name: string;
  amount_minor: number;
  method: 'CASH' | 'CARD';
  status: LocalVoucherSale['status'];
  voucher_id: string | null;
  code_last4: string | null;
  expires_on: string | null;
  sold_by: string;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

const toSale = (r: Row): LocalVoucherSale => ({
  id: r.id,
  shiftId: r.shift_id,
  campaignId: r.campaign_id,
  campaignName: r.campaign_name,
  amountMinor: r.amount_minor,
  method: r.method,
  status: r.status,
  voucherId: r.voucher_id,
  codeLast4: r.code_last4,
  expiresOn: r.expires_on,
  soldBy: r.sold_by,
  createdAt: r.created_at,
  voidedAt: r.voided_at,
  voidReason: r.void_reason,
});

/** Thrown when the Cloud could not be reached, or its answer was lost: the sale stays PENDING. */
export class SaleNotConfirmedError extends OrderError {
  constructor(readonly saleId: string) {
    super("Could not reach DineFlow Cloud, so the voucher was not confirmed. Don't hand over a voucher. Try again, or cancel the sale.");
  }
}

/**
 * Gift vouchers sold on the till. Always online: the Cloud makes the code.
 * The money taken is owed to the customer until the voucher is used, so it
 * is not a sale and is not on any order; cash taken is counted in the
 * shift's expected cash and shown on the X and Z reports.
 */
export class GiftVoucherSales {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
    private readonly auth: PinAuth,
    private readonly deps: {
      credentials: () => DeviceCredentials | null;
      online: () => boolean;
      openShiftId: () => string | null;
      features: () => string[] | null;
      now: () => number;
    },
  ) {}

  /** Campaigns this till may sell, from the last voucher feed. */
  campaigns(): TillVoucherSaleCampaign[] {
    try {
      return JSON.parse(getMeta(this.db, 'voucher_sale_campaigns') ?? '[]') as TillVoucherSaleCampaign[];
    } catch {
      return [];
    }
  }

  /** Whether the Sell gift voucher button shows for the person signed in. */
  status(): GiftVoucherSaleStatus {
    const features = this.deps.features();
    const campaigns = this.campaigns();
    const enabled = (features ? features.includes('voucher.gift_card') : true) && campaigns.length > 0;
    return { enabled, canSell: enabled && this.auth.can(Permission.VOUCHER_SELL), campaigns };
  }

  async sell(input: SellVoucherInput): Promise<SoldVoucher> {
    const session = this.auth.current();
    if (!session) throw new OrderError('Sign in first');
    if (!this.auth.can(Permission.VOUCHER_SELL)) throw new OrderError('You do not have permission to sell gift vouchers');
    const shiftId = this.deps.openShiftId();
    if (!shiftId) throw new OrderError('Open a shift first');
    const creds = this.deps.credentials();
    if (!creds || !this.deps.online()) throw new OrderError('Selling a gift voucher needs the internet. Try again when the till is online.');

    let row: Row;
    if (input.retrySaleId) {
      const found = this.row(input.retrySaleId);
      if (!found || found.status !== 'PENDING') throw new OrderError('That sale is no longer waiting');
      row = found;
    } else {
      const c = this.campaigns().find((x) => x.id === input.campaignId);
      if (!c) throw new OrderError('This voucher is not sold on this till');
      if (input.method !== 'CASH' && input.method !== 'CARD') throw new OrderError('Choose cash or card');
      if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw new OrderError('Enter the voucher amount');
      if (c.faceValueMinor !== null && input.amountMinor !== c.faceValueMinor) throw new OrderError('This voucher is sold for its value only');
      const at = new Date(this.deps.now()).toISOString();
      row = {
        id: uuidv7(this.deps.now()),
        shift_id: shiftId,
        campaign_id: c.id,
        campaign_name: c.name,
        amount_minor: input.amountMinor,
        method: input.method,
        status: 'PENDING',
        voucher_id: null,
        code_last4: null,
        expires_on: null,
        sold_by: session.staffId,
        created_at: at,
        voided_at: null,
        void_reason: null,
      };
      this.db
        .prepare(
          `INSERT INTO voucher_sales (id, shift_id, campaign_id, campaign_name, amount_minor, method, status, sold_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
        )
        .run(row.id, row.shift_id, row.campaign_id, row.campaign_name, row.amount_minor, row.method, row.sold_by, row.created_at);
    }

    let answer: TillVoucherSale;
    try {
      answer = await this.cloud.voucherSell(creds, {
        saleId: row.id,
        campaignId: row.campaign_id,
        amountMinor: row.amount_minor,
        method: row.method,
        staffMemberId: row.sold_by,
        shiftId: row.shift_id,
        issuedTo: input.issuedTo?.trim().slice(0, 120) || null,
        soldAt: row.created_at,
      });
    } catch (error) {
      if (error instanceof CloudRequestError) {
        // The Cloud said no (plan, campaign ended, wrong amount): nothing was sold.
        this.db.prepare(`DELETE FROM voucher_sales WHERE id = ? AND status = 'PENDING'`).run(row.id);
        throw new OrderError(error.message);
      }
      if (error instanceof DeviceRevokedError) throw error;
      throw new SaleNotConfirmedError(row.id);
    }
    if (answer.status !== 'VALID') {
      this.db.prepare(`UPDATE voucher_sales SET status = 'VOIDED', voided_at = ? WHERE id = ?`).run(new Date(this.deps.now()).toISOString(), row.id);
      throw new OrderError('This sale was already taken back');
    }
    this.db.transaction(() => {
      this.db
        .prepare(`UPDATE voucher_sales SET status = 'SOLD', voucher_id = ?, code_last4 = ?, expires_on = ? WHERE id = ?`)
        .run(answer.voucherId, answer.code.slice(-4), answer.expiresOn, row.id);
      audit(this.db, 'voucher.sold', session.staffId, { saleId: row.id, campaignId: row.campaign_id, amountMinor: row.amount_minor, method: row.method, last4: answer.code.slice(-4) });
    })();
    return { sale: toSale(this.row(row.id)!), voucher: answer };
  }

  /** Gives up on a sale that was never confirmed. The Cloud is told to take it back at the next sync, if it got it. */
  abandon(saleId: string): void {
    const session = this.auth.current();
    if (!session) throw new OrderError('Sign in first');
    const r = this.row(saleId);
    if (!r || r.status !== 'PENDING') throw new OrderError('That sale is no longer waiting');
    this.db.transaction(() => {
      this.db.prepare(`UPDATE voucher_sales SET status = 'ABANDONED', voided_at = ?, void_reason = 'Not confirmed; cancelled on the till' WHERE id = ?`).run(new Date(this.deps.now()).toISOString(), saleId);
      audit(this.db, 'voucher.sale_abandoned', session.staffId, { saleId, amountMinor: r.amount_minor, method: r.method });
    })();
  }

  /**
   * Takes back a sale in this shift while the voucher is untouched (online).
   * Needs the refund permission, or a manager's PIN. The caller gives the
   * money back (and opens the drawer for cash).
   */
  async voidSale(saleId: string, reason: string, approval?: Approval): Promise<LocalVoucherSale> {
    const session = this.auth.current();
    if (!session) throw new OrderError('Sign in first');
    const why = reason.trim();
    if (why.length < 3) throw new OrderError('Say why the sale is taken back');
    const r = this.row(saleId);
    if (!r || r.status !== 'SOLD') throw new OrderError('Only a sold voucher can be taken back');
    if (r.shift_id !== this.deps.openShiftId()) throw new OrderError('Only sales from the open shift can be taken back on the till. A manager can refund older ones in Cloud.');
    let by = session.staffId;
    if (!this.auth.can(Permission.REFUND_ISSUE)) {
      if (!approval) throw new OrderError('A manager must approve this', true);
      const ok = await this.auth.verifyApprover(approval.staffId, approval.pin, (s) => s.permissions.includes(Permission.REFUND_ISSUE));
      if (!ok.ok) throw new OrderError(ok.message, true);
      by = approval.staffId;
    }
    const creds = this.deps.credentials();
    if (!creds || !this.deps.online()) throw new OrderError('Taking back a voucher sale needs the internet');
    try {
      await this.cloud.voucherSaleVoid(creds, saleId, why, by);
    } catch (error) {
      if (error instanceof CloudRequestError) throw new OrderError(error.message);
      if (error instanceof DeviceRevokedError) throw error;
      throw new OrderError('Could not reach DineFlow Cloud. The sale was not taken back.');
    }
    this.db.transaction(() => {
      this.db.prepare(`UPDATE voucher_sales SET status = 'VOIDED', voided_at = ?, void_reason = ?, cloud_cleared = 1 WHERE id = ?`).run(new Date(this.deps.now()).toISOString(), why, saleId);
      audit(this.db, 'voucher.sale_voided', session.staffId, { saleId, approvedBy: by, amountMinor: r.amount_minor, method: r.method, reason: why });
    })();
    return toSale(this.row(saleId)!);
  }

  /** At sync: tells the Cloud to take back sales the cashier gave up on. */
  async clearAbandoned(creds: DeviceCredentials): Promise<void> {
    const rows = this.db.prepare(`SELECT id FROM voucher_sales WHERE status = 'ABANDONED' AND cloud_cleared = 0`).all() as { id: string }[];
    for (const { id } of rows) {
      try {
        await this.cloud.voucherSaleVoid(creds, id, 'Not confirmed on the till; cancelled by the cashier', null);
        this.db.prepare('UPDATE voucher_sales SET cloud_cleared = 1 WHERE id = ?').run(id);
      } catch (error) {
        if (error instanceof DeviceRevokedError) throw error;
        // A used voucher (409) or a network blip: try again next time; a used one needs a manager in Cloud.
      }
    }
  }

  /** Sales of a shift, newest first. */
  list(shiftId: string): LocalVoucherSale[] {
    return (this.db.prepare('SELECT * FROM voucher_sales WHERE shift_id = ? ORDER BY created_at DESC, rowid DESC').all(shiftId) as Row[]).map(toSale);
  }

  private row(id: string): Row | undefined {
    return this.db.prepare('SELECT * FROM voucher_sales WHERE id = ?').get(id) as Row | undefined;
  }
}

/** Totals of a shift's gift voucher sales, for the shift's cash count and reports. */
export function voucherSaleTotals(db: PosDatabase, shiftId: string): { count: number; cashMinor: number; cardMinor: number } {
  const r = db
    .prepare(
      `SELECT count(*) AS n, coalesce(sum(CASE WHEN method = 'CASH' THEN amount_minor END), 0) AS cash, coalesce(sum(CASE WHEN method = 'CARD' THEN amount_minor END), 0) AS card
       FROM voucher_sales WHERE shift_id = ? AND status = 'SOLD'`,
    )
    .get(shiftId) as { n: number; cash: number; card: number };
  return { count: r.n, cashMinor: r.cash, cardMinor: r.card };
}

/**
 * The slip the customer gets: the full code (and its QR text for a
 * scanner), the value and the end date. It is not a receipt for a sale
 * and not a tax invoice: the value is used later as payment.
 */
export function voucherSlipDoc(s: SoldVoucher, o: { header: ReceiptHeader; currencyCode: string; timeZone: string; cashierName: string }): PrintDoc {
  const money = (n: number) => `${o.currencyCode} ${formatMinor(n, 2)}`;
  const parts: DocPart[] = [
    { kind: 'title', text: 'GIFT VOUCHER' },
    { kind: 'center', text: o.header.branchName },
    { kind: 'rule' },
    { kind: 'center', text: s.voucher.campaignName },
    { kind: 'center', text: money(s.voucher.amountMinor), bold: true },
    { kind: 'feed' },
    { kind: 'center', text: s.voucher.displayCode, bold: true },
    { kind: 'feed' },
    { kind: 'row', left: 'Valid until', right: s.voucher.expiresOn ?? 'No end date' },
    { kind: 'row', left: 'Use', right: s.voucher.partialUse ? 'Over several visits' : 'In one visit' },
    { kind: 'rule' },
    { kind: 'row', left: 'Sold', right: localTime(s.sale.createdAt, o.timeZone) },
    { kind: 'row', left: 'Paid by', right: s.sale.method === 'CASH' ? 'Cash' : 'Card' },
    { kind: 'row', left: 'Cashier', right: o.cashierName },
    { kind: 'text', text: 'Keep this voucher safe: anyone with the code can use it.' },
    { kind: 'text', text: 'This is not a tax invoice.' },
    { kind: 'feed' },
  ];
  return { parts, openDrawer: s.sale.method === 'CASH' };
}
