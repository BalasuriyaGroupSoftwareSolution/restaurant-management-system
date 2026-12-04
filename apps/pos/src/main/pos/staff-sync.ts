import type { TerminalStaffSnapshot } from '@dineflow/shared-types';
import type { PosDatabase } from '../db/database.js';

/** Replaces the till's copy of staff and role permissions with the cloud's. */
export function saveStaffSnapshot(db: PosDatabase, snapshot: TerminalStaffSnapshot): void {
  db.transaction(() => {
    db.prepare('DELETE FROM staff').run();
    const insertStaff = db.prepare('INSERT INTO staff (id, display_name, role, pin_hash, pin_updated_at) VALUES (?, ?, ?, ?, ?)');
    for (const s of snapshot.staff) insertStaff.run(s.id, s.displayName, s.role, s.pinHash, s.pinUpdatedAt);
    db.prepare('DELETE FROM role_permissions').run();
    const insertRole = db.prepare('INSERT INTO role_permissions (role, permissions, max_discount_percent, version) VALUES (?, ?, ?, ?)');
    for (const r of snapshot.roles) insertRole.run(r.role, JSON.stringify(r.permissions), r.maxDiscountPercent, r.version);
    // Someone removed from the cloud must not keep a lock row (or a sign-in) here.
    db.prepare('DELETE FROM pin_lockout WHERE staff_id NOT IN (SELECT id FROM staff)').run();
  })();
}
