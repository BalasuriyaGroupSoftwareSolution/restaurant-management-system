import { audit, type PosDatabase } from '../db/database.js';
import { uuidv7 } from '../ids.js';
import type { ClockResult, OnShiftEntry } from '../../shared/ipc-contract.js';
import type { PinAuth } from './pin-auth.js';

interface Row {
  id: string;
  staff_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  version: number;
}

/** A shift left open longer than this is closed at the limit when the person next clocks. */
export const MAX_SHIFT_MS = 16 * 3600_000;

/**
 * Clock in and out with a PIN, on the sign-in screen (Phase 4, HR). Works
 * offline: each change is saved here and queued for the cloud.
 */
export class AttendanceService {
  constructor(
    private readonly db: PosDatabase,
    private readonly auth: PinAuth,
    private readonly now: () => number = Date.now,
  ) {}

  /** Who is clocked in on this till now. */
  onShift(): OnShiftEntry[] {
    const rows = this.db
      .prepare(`SELECT a.staff_id, a.clock_in_at, s.display_name FROM attendance a LEFT JOIN staff s ON s.id = a.staff_id WHERE a.clock_out_at IS NULL ORDER BY a.clock_in_at`)
      .all() as { staff_id: string; clock_in_at: string; display_name: string | null }[];
    return rows.map((r) => ({ staffId: r.staff_id, displayName: r.display_name ?? '?', clockInAt: r.clock_in_at }));
  }

  /** Clocks the person in, or out if they are clocked in. Needs their PIN. */
  async clock(staffId: string, pin: string): Promise<ClockResult> {
    const ok = await this.auth.verifyPin(staffId, pin);
    if (!ok.ok) return ok;
    const at = new Date(this.now());
    const open = this.db.prepare('SELECT * FROM attendance WHERE staff_id = ? AND clock_out_at IS NULL ORDER BY clock_in_at DESC LIMIT 1').get(staffId) as Row | undefined;
    if (open) {
      const started = Date.parse(open.clock_in_at);
      // Forgot to clock out yesterday: close the old one at the limit, then clock in now.
      if (at.getTime() - started > MAX_SHIFT_MS) {
        this.save({ ...open, clock_out_at: new Date(started + MAX_SHIFT_MS).toISOString(), version: open.version + 1 }, 'attendance.auto_close');
        this.save({ id: uuidv7(at.getTime()), staff_id: staffId, clock_in_at: at.toISOString(), clock_out_at: null, version: 1 }, 'attendance.clock_in');
        return { ok: true, action: 'IN', displayName: ok.displayName, at: at.toISOString(), note: 'Your last shift had no clock out. A manager can correct it.' };
      }
      const out = at.getTime() > started ? at : new Date(started + 60_000);
      this.save({ ...open, clock_out_at: out.toISOString(), version: open.version + 1 }, 'attendance.clock_out');
      return { ok: true, action: 'OUT', displayName: ok.displayName, at: out.toISOString(), minutes: Math.round((out.getTime() - started) / 60_000) };
    }
    this.save({ id: uuidv7(at.getTime()), staff_id: staffId, clock_in_at: at.toISOString(), clock_out_at: null, version: 1 }, 'attendance.clock_in');
    return { ok: true, action: 'IN', displayName: ok.displayName, at: at.toISOString() };
  }

  private save(r: Row, action: string) {
    this.db.transaction(() => {
      this.db
        .prepare(`INSERT INTO attendance (id, staff_id, clock_in_at, clock_out_at, version) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET clock_out_at = excluded.clock_out_at, version = excluded.version`)
        .run(r.id, r.staff_id, r.clock_in_at, r.clock_out_at, r.version);
      const payload = { id: r.id, staffMemberId: r.staff_id, clockInAt: r.clock_in_at, clockOutAt: r.clock_out_at, version: r.version };
      this.db
        .prepare('INSERT INTO outbox (idempotency_key, type, aggregate_id, payload, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(uuidv7(this.now()), 'attendance.updated', r.id, JSON.stringify(payload), new Date(this.now()).toISOString());
      audit(this.db, action, r.staff_id, { entryId: r.id, at: r.clock_out_at ?? r.clock_in_at });
    })();
  }
}
