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
    const staff = this.db.prepare('SELECT id, display_name, role, pin_hash FROM staff WHERE id = ?').get(staffId) as StaffRow | undefined;
    if (!staff) return { ok: false, reason: 'UNKNOWN_STAFF' };
    if (!staff.pin_hash) return { ok: false, reason: 'NO_PIN' };

    const lock = this.lockRow(staffId) ?? { failed_count: 0, lock_count: 0, locked_until: null };
    if (lock.locked_until && Date.parse(lock.locked_until) > this.now()) {
      return { ok: false, reason: 'LOCKED', lockedUntil: lock.locked_until };
    }

    const good = /^\d{4,8}$/.test(pin) && (await bcrypt.compare(pin, staff.pin_hash));
    if (good) {
      this.db.prepare('DELETE FROM pin_lockout WHERE staff_id = ?').run(staffId);
      const role = this.db
        .prepare('SELECT permissions, max_discount_percent FROM role_permissions WHERE role = ?')
        .get(staff.role) as { permissions: string; max_discount_percent: number } | undefined;
      this.session = {
        staffId,
        displayName: staff.display_name,
        role: staff.role,
        permissions: role ? (JSON.parse(role.permissions) as string[]) : [],
        maxDiscountPercent: role?.max_discount_percent ?? 0,
        signedInAt: new Date(this.now()).toISOString(),
      };
      audit(this.db, 'staff.sign_in', staffId);
      return { ok: true, session: this.session };
    }

    const failed = lock.failed_count + 1;
    if (failed >= MAX_PIN_ATTEMPTS) {
      const lockMs = Math.min(FIRST_LOCK_MS * 2 ** lock.lock_count, MAX_LOCK_MS);
      const lockedUntil = new Date(this.now() + lockMs).toISOString();
      this.saveLock(staffId, { failed_count: 0, lock_count: lock.lock_count + 1, locked_until: lockedUntil });
      audit(this.db, 'staff.pin_locked', staffId, { lockedUntil });
      return { ok: false, reason: 'LOCKED', lockedUntil };
    }
    this.saveLock(staffId, { failed_count: failed, lock_count: lock.lock_count, locked_until: null });
    audit(this.db, 'staff.pin_wrong', staffId);
    return { ok: false, reason: 'WRONG_PIN', attemptsLeft: MAX_PIN_ATTEMPTS - failed };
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
