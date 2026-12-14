import { describe, expect, it } from 'vitest';
import { setUpSellingTill } from '../test-helpers.js';

interface OutboxRow {
  type: string;
  aggregate_id: string;
  payload: string;
}

describe('Clock in and out (attendance)', () => {
  it('clocks in and out with a PIN, without signing in, and queues each change for the cloud', async () => {
    const { pos, clock } = await setUpSellingTill();
    pos.pin.signOut();
    expect((await pos.attendance.clock('staff0000002', '0000')).ok).toBe(false);

    const inn = await pos.attendance.clock('staff0000002', '1357');
    expect(inn).toMatchObject({ ok: true, action: 'IN' });
    expect(pos.pin.current()).toBeNull();
    expect(pos.attendanceStatus().onShift.map((o) => o.staffId)).toEqual(['staff0000002']);
    expect(pos.attendanceStatus().enabled).toBe(true); // someone is clocked in

    clock.now += 8 * 3600_000 + 15 * 60_000;
    const out = await pos.attendance.clock('staff0000002', '1357');
    expect(out).toMatchObject({ ok: true, action: 'OUT', minutes: 495 });
    expect(pos.attendanceStatus().onShift).toEqual([]);

    const rows = pos.database.prepare(`SELECT type, aggregate_id, payload FROM outbox WHERE type = 'attendance.updated' ORDER BY seq`).all() as OutboxRow[];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.aggregate_id).toBe(rows[1]!.aggregate_id);
    expect(JSON.parse(rows[1]!.payload)).toMatchObject({ staffMemberId: 'staff0000002', version: 2, clockOutAt: new Date(clock.now).toISOString() });
  });

  it('closes a shift left open overnight at 16 hours and clocks in again', async () => {
    const { pos, clock } = await setUpSellingTill();
    await pos.attendance.clock('staff0000001', '2580');
    clock.now += 30 * 3600_000;
    const r = await pos.attendance.clock('staff0000001', '2580');
    expect(r).toMatchObject({ ok: true, action: 'IN' });
    expect(r.ok && r.note).toMatch(/no clock out/);
    const rows = pos.database.prepare('SELECT clock_in_at, clock_out_at FROM attendance ORDER BY clock_in_at').all() as { clock_in_at: string; clock_out_at: string | null }[];
    expect(Date.parse(rows[0]!.clock_out_at!) - Date.parse(rows[0]!.clock_in_at)).toBe(16 * 3600_000);
    expect(rows[1]!.clock_out_at).toBeNull();
  });
});
