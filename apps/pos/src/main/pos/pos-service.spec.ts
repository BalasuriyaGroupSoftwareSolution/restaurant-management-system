import { join } from 'node:path';
import { POS_MAX_OFFLINE_HOURS } from '@dineflow/shared-types';
import { PosService } from './pos-service.js';
import { CloudClient } from '../cloud/cloud-client.js';
import { FakeCloud, FakeProtector, keyStore, tempDir, staffSnapshot } from '../test-helpers.js';
import { FIRST_LOCK_MS, MAX_PIN_ATTEMPTS } from './pin-auth.js';
import { getMeta } from '../db/database.js';

const HOUR = 3_600_000;

function setUp() {
  const dir = tempDir();
  const cloud = new FakeCloud();
  const clock = { now: Date.parse('2026-12-04T08:00:00Z') };
  const protector = new FakeProtector(7);
  const make = () =>
    new PosService({
      dbFile: join(dir, 'pos.db'),
      backupDir: join(dir, 'backups'),
      keys: keyStore(dir, protector),
      cloud: new CloudClient(cloud.fetch),
      now: () => clock.now,
    });
  return { dir, cloud, clock, make };
}

describe('POS shell', () => {
  it('pairs with a code, downloads staff, and refuses a wrong code or a plain-http address', async () => {
    const { make } = setUp();
    const pos = make();
    expect(pos.state().blocks).toEqual(['NOT_PAIRED']);
    expect(await pos.pair('http://dineflow.example.com', 'ABCD2345')).toEqual({ ok: false, message: 'The cloud address must start with https://' });
    expect(await pos.pair('https://api.dineflow.example.com', 'WRONG999')).toMatchObject({ ok: false });
    expect(await pos.pair('https://api.dineflow.example.com/', 'abcd-2345')).toEqual({ ok: true });
    const state = pos.state();
    expect(state.paired).toBe(true);
    expect(state.terminal?.terminalCode).toBe('T1');
    expect(state.canSell).toBe(true);
    expect(pos.pin.listStaff().map((s) => s.displayName)).toEqual(['Kumari', 'New Waiter', 'Nimal']);
    expect(await pos.pair('https://api.dineflow.example.com', 'ABCD2345')).toEqual({ ok: false, message: 'This till is already paired' });
    pos.close();
  });

  it('keeps the device secret out of the database', async () => {
    const { make } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    const dump = JSON.stringify(pos.database.prepare('SELECT * FROM meta').all());
    expect(dump).not.toContain('secret-abc');
    pos.close();
  });

  it('signs staff in offline with a PIN and locks after 5 wrong tries, even across a restart', async () => {
    const { make, cloud, clock } = setUp();
    let pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    cloud.mode = 'offline';
    const nimal = 'staff0000001';

    const ok = await pos.pin.signIn(nimal, '2580');
    expect(ok).toMatchObject({ ok: true, session: { displayName: 'Nimal', role: 'CASHIER', maxDiscountPercent: 10 } });
    expect(pos.pin.can('payment.take')).toBe(true);
    expect(pos.pin.can('refund.issue')).toBe(false);
    pos.pin.signOut();
    expect(await pos.pin.signIn('staff0000003', '1111')).toEqual({ ok: false, reason: 'NO_PIN' });

    for (let i = 1; i < MAX_PIN_ATTEMPTS; i++) {
      expect(await pos.pin.signIn(nimal, '0000')).toEqual({ ok: false, reason: 'WRONG_PIN', attemptsLeft: MAX_PIN_ATTEMPTS - i });
    }
    pos.close();
    pos = make(); // restart does not reset the count
    const locked = await pos.pin.signIn(nimal, '0000');
    expect(locked).toMatchObject({ ok: false, reason: 'LOCKED' });
    expect(await pos.pin.signIn(nimal, '2580')).toMatchObject({ ok: false, reason: 'LOCKED' }); // even the right PIN
    clock.now += FIRST_LOCK_MS + 1000;
    expect(await pos.pin.signIn(nimal, '2580')).toMatchObject({ ok: true });
    const actions = pos.database.prepare('SELECT action FROM audit_log').all() as { action: string }[];
    expect(actions.map((a) => a.action)).toContain('staff.pin_locked');
    pos.close();
  });

  it('a second lock lasts twice as long', async () => {
    const { make, clock } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    const lockOnce = async () => {
      for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) await pos.pin.signIn('staff0000001', '0000');
    };
    await lockOnce();
    clock.now += FIRST_LOCK_MS + 1000;
    await lockOnce();
    clock.now += FIRST_LOCK_MS + 1000;
    expect(await pos.pin.signIn('staff0000001', '2580')).toMatchObject({ reason: 'LOCKED' });
    clock.now += FIRST_LOCK_MS;
    expect(await pos.pin.signIn('staff0000001', '2580')).toMatchObject({ ok: true });
    pos.close();
  });

  it('stops selling after 72 hours without reaching the cloud, and starts again after a check-in', async () => {
    const { make, cloud, clock } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    cloud.mode = 'offline';
    clock.now += (POS_MAX_OFFLINE_HOURS - 1) * HOUR;
    expect(await pos.checkIn()).toMatchObject({ ok: false });
    expect(pos.state().canSell).toBe(true);
    expect(pos.state().hoursUntilLock).toBe(1);
    clock.now += 2 * HOUR;
    expect(pos.state().blocks).toEqual(['CHECK_IN_OVERDUE']);
    expect(pos.state().canSell).toBe(false);
    cloud.mode = 'ok';
    expect(await pos.checkIn()).toEqual({ ok: true });
    expect(pos.state().canSell).toBe(true);
    pos.close();
  });

  it('a disabled till stops at once, forgets its secret, signs staff out and keeps its data', async () => {
    const { make, cloud, dir } = setUp();
    let pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    await pos.pin.signIn('staff0000002', '1357');
    cloud.mode = 'revoked';
    expect(await pos.checkIn()).toEqual({ ok: false, message: 'This till was disabled in the dashboard. Ask a manager.' });
    const state = pos.state();
    expect(state.blocks).toContain('DEVICE_REVOKED');
    expect(state.canSell).toBe(false);
    expect(state.session).toBeNull();
    expect(keyStore(dir, new FakeProtector(7)).get('device-secret')).toBeNull();
    pos.close();
    pos = make(); // still blocked after a restart
    expect(pos.state().blocks).toContain('DEVICE_REVOKED');
    expect((pos.database.prepare('SELECT count(*) AS n FROM audit_log').get() as { n: number }).n).toBeGreaterThan(0);
    cloud.mode = 'ok';
    expect(await pos.checkIn()).toMatchObject({ ok: false }); // no secret any more
    pos.close();
  });

  it('a restored backup may not sell until the till has re-synced with the cloud', async () => {
    const { make, cloud } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    await pos.pin.signIn('staff0000002', '1357');
    expect(pos.backupNow()).toEqual({ ok: true });
    const [backup] = pos.listBackups();
    expect(backup?.file).toMatch(/^pos-backup-\d{8}T\d{6}Z\.db$/);

    cloud.snapshot = { ...staffSnapshot(), staff: staffSnapshot().staff.slice(0, 1) };
    await pos.checkIn();
    expect(pos.pin.listStaff()).toHaveLength(1);

    cloud.mode = 'offline';
    expect(pos.restore('../../etc/passwd')).toMatchObject({ ok: false });
    expect(pos.restore(backup!.file)).toEqual({ ok: true });
    expect(pos.pin.listStaff()).toHaveLength(3); // the old data is back
    expect(pos.state().blocks).toEqual(['RESYNC_AFTER_RESTORE']);
    expect(pos.state().session).toBeNull();
    expect(await pos.checkIn()).toMatchObject({ ok: false });
    expect(pos.state().canSell).toBe(false);
    cloud.mode = 'ok';
    expect(await pos.checkIn()).toEqual({ ok: true });
    expect(pos.state().canSell).toBe(true);
    expect(getMeta(pos.database, 'needs_resync')).toBeNull();
    expect(pos.pin.listStaff()).toHaveLength(1); // and the cloud's current data replaced it
    pos.close();
  });
});
