import { Permission, type PaymentMethod, type PosShift, type ShiftTotals } from '@dineflow/shared-types';
import { audit, type PosDatabase } from '../db/database.js';
import { localDate, uuidv7 } from '../ids.js';
import type { PinAuth } from './pin-auth.js';
import { OrderError } from './order-service.js';
import { voucherSaleTotals } from './voucher-sales.js';
import type { Approval } from '../../shared/orders.js';

interface ShiftRow {
  id: string;
  status: 'OPEN' | 'CLOSED';
  business_date: string;
  opened_by: string;
  opened_at: string;
  opening_float_minor: number;
  closed_by: string | null;
  closed_at: string | null;
  counted_cash_minor: number | null;
  expected_cash_minor: number | null;
  variance_minor: number | null;
  close_note: string | null;
  totals: string | null;
  version: number;
}

type MovementType = 'PAY_IN' | 'PAY_OUT' | 'NO_SALE';
const MAX_CASH = 100_000_000_00; // 100 million in minor units: a typo guard

/**
 * Till shifts: one cash drawer session from opening float to cash count.
 * Payments need an open shift. Each change is saved with an outbox entry
 * in one transaction, like orders.
 */
export class ShiftService {
  constructor(
    private readonly db: PosDatabase,
    private readonly auth: PinAuth,
    private readonly timeZone: () => string,
    private readonly now: () => number = Date.now,
  ) {}

  current(): PosShift | null {
    const row = this.db.prepare(`SELECT id FROM shifts WHERE status = 'OPEN'`).get() as { id: string } | undefined;
    return row ? this.get(row.id) : null;
  }

  get(id: string): PosShift {
    const r = this.db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) as ShiftRow | undefined;
    if (!r) throw new OrderError('Shift not found');
    const movements = (
      this.db.prepare('SELECT id, type, amount_minor, reason, by_staff, at FROM cash_movements WHERE shift_id = ? ORDER BY at, rowid').all(id) as {
        id: string;
        type: MovementType;
        amount_minor: number;
        reason: string;
        by_staff: string;
        at: string;
      }[]
    ).map((m) => ({ id: m.id, type: m.type, amountMinor: m.amount_minor, reason: m.reason, by: m.by_staff, at: m.at }));
    return {
      id: r.id,
      status: r.status,
      businessDate: r.business_date,
      openedBy: r.opened_by,
      openedAt: r.opened_at,
      openingFloatMinor: r.opening_float_minor,
      closedBy: r.closed_by,
      closedAt: r.closed_at,
      countedCashMinor: r.counted_cash_minor,
      expectedCashMinor: r.expected_cash_minor,
      varianceMinor: r.variance_minor,
      closeNote: r.close_note,
      version: r.version,
      movements,
      // A closed shift keeps the totals it closed with.
      totals: r.totals ? (JSON.parse(r.totals) as ShiftTotals) : this.totals(r.id, r.opening_float_minor, r.opened_at),
    };
  }

  open(openingFloatMinor: number): PosShift {
    const staff = this.requireStaff(Permission.SHIFT_OPEN_CLOSE);
    if (this.current()) throw new OrderError('A shift is already open on this till');
    checkCash(openingFloatMinor, 'Opening float', true);
    const at = new Date(this.now());
    const id = uuidv7(at.getTime());
    return this.write(id, 'shift.opened', () => {
      this.db
        .prepare(`INSERT INTO shifts (id, status, business_date, opened_by, opened_at, opening_float_minor) VALUES (?, 'OPEN', ?, ?, ?, ?)`)
        .run(id, localDate(at, this.timeZone()), staff, at.toISOString(), openingFloatMinor);
      audit(this.db, 'shift.opened', staff, { shiftId: id, openingFloatMinor });
    });
  }

  /** Cash put in or taken out of the drawer, or the drawer opened without a sale. The caller opens the drawer. */
  async cashMovement(type: MovementType, amountMinor: number, reason: string, approval?: Approval): Promise<PosShift> {
    const staff = this.requireStaff();
    const shift = this.current();
    if (!shift) throw new OrderError('Open a shift first');
    const why = reason.trim();
    if (!why || why.length > 200) throw new OrderError('Give a short reason');
    if (type === 'NO_SALE') amountMinor = 0;
    else checkCash(amountMinor, 'Amount', false);
    const by = await this.authorise(type === 'NO_SALE' ? Permission.DRAWER_OPEN_NO_SALE : Permission.SHIFT_OPEN_CLOSE, approval, staff);
    return this.write(shift.id, 'shift.cash_movement', () => {
      this.db
        .prepare('INSERT INTO cash_movements (id, shift_id, type, amount_minor, reason, by_staff, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(uuidv7(this.now()), shift.id, type, amountMinor, why, by, new Date(this.now()).toISOString());
      audit(this.db, `shift.${type.toLowerCase()}`, staff, { shiftId: shift.id, amountMinor, approvedBy: by, reason: why });
    });
  }

  /**
   * Closes the shift with the cash counted in the drawer. The difference from
   * what should be there is recorded, never hidden. Open orders stay open and
   * are paid in the next shift.
   */
  close(countedCashMinor: number, note: string | null): PosShift {
    const staff = this.requireStaff(Permission.SHIFT_OPEN_CLOSE);
    const shift = this.current();
    if (!shift) throw new OrderError('No shift is open');
    checkCash(countedCashMinor, 'Counted cash', true);
    const pending = this.db.prepare(`SELECT count(*) AS n FROM payments WHERE shift_id = ? AND status = 'PENDING'`).get(shift.id) as { n: number };
    if (pending.n > 0) throw new OrderError('A card payment is still waiting for the card provider. Check it before closing the shift.');
    const totals = this.totals(shift.id, shift.openingFloatMinor, shift.openedAt);
    const variance = countedCashMinor - totals.expectedCashMinor;
    const why = note?.trim() || null;
    if (variance !== 0 && !why) throw new OrderError('The cash does not match. Say why in the note.');
    return this.write(shift.id, 'shift.closed', () => {
      this.db
        .prepare(
          `UPDATE shifts SET status = 'CLOSED', closed_by = ?, closed_at = ?, counted_cash_minor = ?, expected_cash_minor = ?, variance_minor = ?,
             close_note = ?, totals = ? WHERE id = ?`,
        )
        .run(staff, new Date(this.now()).toISOString(), countedCashMinor, totals.expectedCashMinor, variance, why, JSON.stringify(totals), shift.id);
      audit(this.db, 'shift.closed', staff, { shiftId: shift.id, countedCashMinor, expected: totals.expectedCashMinor, variance });
    });
  }

  /** The X report: totals so far. Also what a closed shift keeps. */
  totals(shiftId: string, openingFloatMinor: number, openedAt: string): ShiftTotals {
    const sales = this.db
      .prepare(
        `SELECT count(*) AS n, coalesce(sum(total_minor), 0) AS total, coalesce(sum(tax_minor), 0) AS tax, coalesce(sum(discount_minor), 0) AS discount,
                coalesce(sum(json_extract(service_charge, '$.totalMinor')), 0) AS service
         FROM orders WHERE shift_id = ? AND status IN ('PAID', 'REFUNDED')`,
      )
      .get(shiftId) as { n: number; total: number; tax: number; discount: number; service: number };
    const byMethod: Record<PaymentMethod, number> = { CASH: 0, CARD_TERMINAL: 0, CARD_INTEGRATED: 0, VOUCHER: 0 };
    for (const row of this.db
      .prepare(`SELECT method, coalesce(sum(amount_minor), 0) AS amount FROM payments WHERE shift_id = ? AND status = 'APPROVED' AND amount_minor > 0 GROUP BY method`)
      .all(shiftId) as { method: PaymentMethod; amount: number }[]) {
      byMethod[row.method] = row.amount;
    }
    const refunds = this.db.prepare(`SELECT coalesce(-sum(amount_minor), 0) AS r FROM payments WHERE shift_id = ? AND amount_minor < 0`).get(shiftId) as { r: number };
    const cashNet = this.db
      .prepare(`SELECT coalesce(sum(amount_minor), 0) AS c FROM payments WHERE shift_id = ? AND status = 'APPROVED' AND method = 'CASH'`)
      .get(shiftId) as { c: number };
    const moves = this.db
      .prepare(
        `SELECT coalesce(sum(CASE WHEN type = 'PAY_IN' THEN amount_minor END), 0) AS ins, coalesce(sum(CASE WHEN type = 'PAY_OUT' THEN amount_minor END), 0) AS outs
         FROM cash_movements WHERE shift_id = ?`,
      )
      .get(shiftId) as { ins: number; outs: number };
    const voided = this.db.prepare(`SELECT count(*) AS n FROM orders WHERE status = 'VOIDED' AND updated_at >= ?`).get(openedAt) as { n: number };
    // Gift vouchers sold here: not sales, but their cash is in the drawer.
    const giftVoucherSales = voucherSaleTotals(this.db, shiftId);
    return {
      orders: sales.n,
      salesMinor: sales.total,
      taxMinor: sales.tax,
      discountMinor: sales.discount,
      serviceChargeMinor: sales.service,
      voidedOrders: voided.n,
      refundsMinor: refunds.r,
      byMethod,
      payInsMinor: moves.ins,
      payOutsMinor: moves.outs,
      giftVoucherSales,
      expectedCashMinor: openingFloatMinor + cashNet.c + moves.ins - moves.outs + giftVoucherSales.cashMinor,
    };
  }

  private write(shiftId: string, eventType: string, change: () => void): PosShift {
    this.db.transaction(() => {
      change();
      const at = new Date(this.now()).toISOString();
      this.db.prepare('UPDATE shifts SET version = version + 1 WHERE id = ?').run(shiftId);
      const shift = this.get(shiftId);
      this.db
        .prepare('INSERT INTO outbox (idempotency_key, type, aggregate_id, payload, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(uuidv7(this.now()), eventType, shiftId, JSON.stringify(shift), at);
    })();
    return this.get(shiftId);
  }

  private requireStaff(permission?: string): string {
    const session = this.auth.current();
    if (!session) throw new OrderError('Sign in first');
    if (permission && !session.permissions.includes(permission)) throw new OrderError('You do not have permission to do this');
    return session.staffId;
  }

  private async authorise(permission: string, approval: Approval | undefined, staff: string): Promise<string> {
    if (this.auth.can(permission)) return staff;
    if (!approval) throw new OrderError('A manager must approve this', true);
    const result = await this.auth.verifyApprover(approval.staffId, approval.pin, (s) => s.permissions.includes(permission));
    if (!result.ok) throw new OrderError(result.message, true);
    return approval.staffId;
  }
}

function checkCash(amount: number, what: string, zeroAllowed: boolean): void {
  if (!Number.isSafeInteger(amount) || amount < 0 || (!zeroAllowed && amount === 0) || amount > MAX_CASH) {
    throw new OrderError(`${what} is not a valid amount`);
  }
}
