import bcrypt from 'bcryptjs';
import { audit, type PosDatabase } from '../db/database.js';
import type { SignInResult, StaffSession, StaffTile } from '../../shared/ipc-contract.js';

/** Wrong PINs allowed before a lock. */
export const MAX_PIN_ATTEMPTS = 5;
/** First lock is 5 minutes; each further lock doubles, up to 1 hour. */
export const FIRST_LOCK_MS = 5 * 60_000;
export const MAX_LOCK_MS = 60 * 60_000;

interface StaffRow {
  id: string;
  display_name: string;
  role: string;
  pin_hash: string | null;
}

interface LockRow {
  failed_count: number;
  lock_count: number;
  locked_until: string | null;
}

/**
 * Staff sign-in with a PIN, checked offline against the hashes copied from
 * the cloud. Wrong tries are counted in the database, so restarting the app
 * does not reset a lock.
 */
export class PinAuth {
  private session: StaffSession | null = null;

  constructor(
    private readonly db: PosDatabase,
    private readonly now: () => number = Date.now,
  ) {}

  current(): StaffSession | null {
    return this.session;
  }

  signOut(): void {
    if (this.session) audit(this.db, 'staff.sign_out', this.session.staffId);
    this.session = null;
  }

  listStaff(): StaffTile[] {
    const rows = this.db.prepare('SELECT id, display_name, role, pin_hash FROM staff ORDER BY display_name').all() as StaffRow[];
    return rows.map((r) => {
      const lock = this.lockRow(r.id);
      const lockedUntil = lock?.locked_until && Date.parse(lock.locked_until) > this.now() ? lock.locked_until : null;
      return { id: r.id, displayName: r.display_name, role: r.role, hasPin: r.pin_hash !== null, lockedUntil };
    });
  }

  async signIn(staffId: string, pin: string): Promise<SignInResult> {
    const checked = await this.checkPin(staffId, pin);
    if (!checked.ok) return checked.result;
    this.session = { ...checked.who, signedInAt: new Date(this.now()).toISOString() };
    audit(this.db, 'staff.sign_in', staffId);
    return { ok: true, session: this.session };
  }

  /**
   * A second person approves an action with their PIN (for example a manager
   * approving a void). Does not change who is signed in. Wrong PINs count
   * towards that person's lock like at sign-in.
   */
  async verifyApprover(
    staffId: string,
    pin: string,
    allowed: (who: { permissions: string[]; maxDiscountPercent: number }) => boolean,
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    const checked = await this.checkPin(staffId, pin);
    if (!checked.ok) {
      const r = checked.result;
      const message =
        r.ok === false && r.reason === 'WRONG_PIN'
          ? `Wrong PIN. ${r.attemptsLeft} tries left.`
          : r.ok === false && r.reason === 'LOCKED'
            ? 'That PIN is locked for now'
            : 'That person cannot approve';
      return { ok: false, message };
    }
    if (!allowed(checked.who)) return { ok: false, message: `${checked.who.displayName} is not allowed to approve this` };
    audit(this.db, 'staff.approved', staffId, { for: this.session?.staffId ?? null });
    return { ok: true };
  }

  /** Checks a PIN without signing in (clock in and out). Wrong PINs count towards the lock. */
  async verifyPin(staffId: string, pin: string): Promise<{ ok: true; displayName: string } | { ok: false; message: string }> {
    const checked = await this.checkPin(staffId, pin);
    if (checked.ok) return { ok: true, displayName: checked.who.displayName };
    const r = checked.result;
    if (r.ok === false && r.reason === 'WRONG_PIN') return { ok: false, message: `Wrong PIN. ${r.attemptsLeft} tries left.` };
    if (r.ok === false && r.reason === 'LOCKED') return { ok: false, message: 'That PIN is locked for now. Ask a manager.' };
    return { ok: false, message: 'This person has no PIN yet. A manager sets it in the dashboard.' };
  }

  private async checkPin(
    staffId: string,
    pin: string,
  ): Promise<{ ok: true; who: Omit<StaffSession, 'signedInAt'> } | { ok: false; result: SignInResult }> {
    const staff = this.db.prepare('SELECT id, display_name, role, pin_hash FROM staff WHERE id = ?').get(staffId) as StaffRow | undefined;
    if (!staff) return { ok: false, result: { ok: false, reason: 'UNKNOWN_STAFF' } };
    if (!staff.pin_hash) return { ok: false, result: { ok: false, reason: 'NO_PIN' } };

    const lock = this.lockRow(staffId) ?? { failed_count: 0, lock_count: 0, locked_until: null };
    if (lock.locked_until && Date.parse(lock.locked_until) > this.now()) {
      return { ok: false, result: { ok: false, reason: 'LOCKED', lockedUntil: lock.locked_until } };
    }

    const good = /^\d{4,8}$/.test(pin) && (await bcrypt.compare(pin, staff.pin_hash));
    if (good) {
      this.db.prepare('DELETE FROM pin_lockout WHERE staff_id = ?').run(staffId);
      const role = this.db
        .prepare('SELECT permissions, max_discount_percent FROM role_permissions WHERE role = ?')
        .get(staff.role) as { permissions: string; max_discount_percent: number } | undefined;
      return {
        ok: true,
        who: {
          staffId,
          displayName: staff.display_name,
          role: staff.role,
          permissions: role ? (JSON.parse(role.permissions) as string[]) : [],
          maxDiscountPercent: role?.max_discount_percent ?? 0,
        },
      };
    }

    const failed = lock.failed_count + 1;
    if (failed >= MAX_PIN_ATTEMPTS) {
      const lockMs = Math.min(FIRST_LOCK_MS * 2 ** lock.lock_count, MAX_LOCK_MS);
      const lockedUntil = new Date(this.now() + lockMs).toISOString();
      this.saveLock(staffId, { failed_count: 0, lock_count: lock.lock_count + 1, locked_until: lockedUntil });
      audit(this.db, 'staff.pin_locked', staffId, { lockedUntil });
      return { ok: false, result: { ok: false, reason: 'LOCKED', lockedUntil } };
    }
    this.saveLock(staffId, { failed_count: failed, lock_count: lock.lock_count, locked_until: null });
    audit(this.db, 'staff.pin_wrong', staffId);
    return { ok: false, result: { ok: false, reason: 'WRONG_PIN', attemptsLeft: MAX_PIN_ATTEMPTS - failed } };
  }

  /** Checks a permission for the signed-in person, offline. */
  can(permission: string): boolean {
    return this.session?.permissions.includes(permission) ?? false;
  }

  private lockRow(staffId: string): LockRow | undefined {
    return this.db.prepare('SELECT failed_count, lock_count, locked_until FROM pin_lockout WHERE staff_id = ?').get(staffId) as
      | LockRow
      | undefined;
  }

  private saveLock(staffId: string, row: LockRow): void {
    this.db
      .prepare(
        `INSERT INTO pin_lockout (staff_id, failed_count, lock_count, locked_until) VALUES (?, ?, ?, ?)
         ON CONFLICT(staff_id) DO UPDATE SET failed_count = excluded.failed_count, lock_count = excluded.lock_count, locked_until = excluded.locked_until`,
      )
      .run(staffId, row.failed_count, row.lock_count, row.locked_until);
  }
}
