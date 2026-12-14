import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { PosServiceOptions } from './pos-service.js';
import { setUpSellingTill } from '../test-helpers.js';
import { getMeta } from '../db/database.js';

const MANAGER = { staffId: 'staff0000002', pin: '1357' };
const MIN = 60_000;

function release(version: string, mandatory = false) {
  const payload = Buffer.from(`FAKE-NSIS-INSTALLER-${version}`);
  return {
    payload,
    manifest: {
      version,
      channel: 'stable',
      fileName: `DineFlow-POS-Setup-${version}.exe`,
      downloadUrl: `https://downloads.example.com/DineFlow-POS-Setup-${version}.exe`,
      sha512: createHash('sha512').update(payload).digest('base64'),
      sha256: null,
      sizeBytes: payload.length,
      releaseNotes: 'Faster bills',
      mandatory,
      rolloutPercent: 100,
      publishedAt: '2026-12-12T00:00:00.000Z',
    },
  };
}

async function tillWithUpdate(mandatory = false, verifyInstaller?: PosServiceOptions['verifyInstaller'], expectReady = true) {
  const idle = { seconds: 0 };
  const launched: string[] = [];
  const quits: number[] = [];
  const extra: Partial<PosServiceOptions> = {
    appVersion: '0.2.0',
    idleSeconds: () => idle.seconds,
    launchInstaller: (p) => launched.push(p),
    quitApp: () => quits.push(1),
    verifyInstaller,
  };
  const t = await setUpSellingTill({ extra });
  extra.updateFetch = t.cloud.fetch;
  // Rebuild with the download fetch now that the fake cloud exists.
  t.pos.close();
  const pos = t.make();
  await pos.pin.signIn('staff0000001', '2580');
  t.cloud.posUpdate = release('0.3.0', mandatory);
  if (expectReady) expect(await pos.checkForUpdate()).toEqual({ ok: true });
  return { ...t, pos, idle, launched, quits, extra };
}

const audits = (pos: { database: { prepare: (sql: string) => { all: () => unknown[] } } }) =>
  (pos.database.prepare('SELECT action, detail FROM audit_log ORDER BY rowid').all() as { action: string; detail: string | null }[]).filter((a) =>
    a.action.startsWith('pos.update'),
  );

describe('POS automatic updates', () => {
  it('asks the cloud as this till (for staged rollouts) and downloads the update', async () => {
    const { pos, cloud } = await tillWithUpdate();
    expect(cloud.calls.some((u) => /\/pos-updates\/latest\?terminal=term/.test(u))).toBe(true);
    expect(pos.state().update).toMatchObject({ status: 'READY', availableVersion: '0.3.0', waitingFor: 'IN_USE' });
    pos.close();
  });

  it('never installs mid-order or while someone is using the till, and installs by itself once it is free', async () => {
    const { pos, idle, launched, quits, clock } = await tillWithUpdate();
    const order = pos.orders.create({ channel: 'TAKEAWAY', customerName: 'Saman' });
    pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    idle.seconds = 60 * 60;
    expect(await pos.autoUpdateTick()).toBeNull();
    expect(pos.state().update.waitingFor).toBe('OPEN_ORDERS');

    await pos.orders.voidOrder(order.id, 'Customer left');
    idle.seconds = 5 * 60;
    expect(await pos.autoUpdateTick()).toBeNull();
    expect(pos.state().update.waitingFor).toBe('IN_USE');

    // A shift is open: only in the quiet hours. 05:00 UTC is 10:30 in Colombo.
    pos.shifts.open(0);
    idle.seconds = 20 * 60;
    expect(await pos.autoUpdateTick()).toBeNull();
    expect(pos.state().update.waitingFor).toBe('SHIFT_OPEN');
    expect(launched).toHaveLength(0);

    clock.now = Date.parse('2026-12-04T21:45:00Z'); // 03:15 in Colombo
    expect(await pos.autoUpdateTick()).toEqual({ ok: true });
    expect(launched).toHaveLength(1);
    expect(launched[0]).toMatch(/DineFlow-POS-Setup-0\.3\.0\.exe$/);
    expect(quits).toHaveLength(1);
    expect(JSON.parse(getMeta(pos.database, 'update_attempt')!)).toMatchObject({ version: '0.3.0', count: 1 });
    expect(audits(pos).map((a) => a.action)).toEqual(['pos.update_auto_install']);
    pos.close();
  });

  it('records a finished update on the next start, and a failed one counts towards the 3-try limit', async () => {
    const { pos, idle, make, extra } = await tillWithUpdate();
    idle.seconds = 20 * 60;
    expect(await pos.autoUpdateTick()).toEqual({ ok: true });
    pos.close();

    // The installer did not finish: the till starts again on 0.2.0.
    const again = make();
    await again.pin.signIn('staff0000001', '2580');
    expect(await again.checkForUpdate()).toEqual({ ok: true });
    expect(again.state().update).toMatchObject({ failedAttempts: 1, waitingFor: 'RETRY_LATER' });
    again.close();

    // The next try works: the till starts on 0.3.0.
    extra.appVersion = '0.3.0';
    const updated = make();
    expect(audits(updated).map((a) => a.action)).toEqual(['pos.update_auto_install', 'pos.update_failed', 'pos.updated']);
    expect(getMeta(updated.database, 'update_attempt')).toBeNull();
    expect(await updated.checkForUpdate()).toEqual({ ok: true });
    expect(updated.state().update).toMatchObject({ status: 'UP_TO_DATE', waitingFor: null });
    updated.close();
  });

  it('lets a manager postpone a normal update for up to 3 days, then it installs when free', async () => {
    const { pos, idle, clock, launched } = await tillWithUpdate();
    idle.seconds = 20 * 60;
    // Only managers may postpone (checked in ipc.ts); the service just applies the rule.
    await pos.pin.signIn(MANAGER.staffId, MANAGER.pin);
    expect(pos.postponeUpdate()).toEqual({ ok: true });
    expect(pos.state().update.waitingFor).toBe('POSTPONED');
    expect(await pos.autoUpdateTick()).toBeNull();
    expect(pos.postponeUpdate()).toEqual({ ok: true });
    expect(pos.postponeUpdate()).toEqual({ ok: true });
    expect(pos.state().update.canPostponeUntil).toBeNull();
    expect(pos.postponeUpdate()).toMatchObject({ ok: false, message: expect.stringMatching(/3 days/) });

    clock.now += 3 * 24 * 60 * MIN + MIN;
    expect(await pos.autoUpdateTick()).toEqual({ ok: true });
    expect(launched).toHaveLength(1);
    expect(audits(pos).map((a) => a.action)).toEqual(['pos.update_postponed', 'pos.update_postponed', 'pos.update_postponed', 'pos.update_auto_install']);
    pos.close();
  });

  it('does not let anyone postpone a required update', async () => {
    const { pos } = await tillWithUpdate(true);
    await pos.pin.signIn(MANAGER.staffId, MANAGER.pin);
    expect(pos.state().update.canPostponeUntil).toBeNull();
    expect(pos.postponeUpdate()).toMatchObject({ ok: false, message: expect.stringMatching(/required/) });
    pos.close();
  });

  it('a manager can still install at once, but never with an open order', async () => {
    const { pos, launched } = await tillWithUpdate();
    const order = pos.orders.create({ channel: 'TAKEAWAY', customerName: 'Saman' });
    pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(await pos.installUpdate()).toMatchObject({ ok: false, message: expect.stringMatching(/open orders/) });
    await pos.orders.voidOrder(order.id, 'Customer left');
    expect(await pos.installUpdate()).toEqual({ ok: true });
    expect(launched).toHaveLength(1);
    expect(audits(pos).map((a) => a.action)).toEqual(['pos.update_install']);
    pos.close();
  });

  it('refuses an installer that fails the publisher check', async () => {
    const { pos, idle, launched } = await tillWithUpdate(false, async () => 'The update is not validly signed (NotSigned)', false);
    expect(await pos.checkForUpdate()).toMatchObject({ ok: false, message: expect.stringMatching(/not validly signed/) });
    expect(pos.state().update.status).toBe('ERROR');
    idle.seconds = 60 * 60;
    expect(await pos.autoUpdateTick()).toBeNull();
    expect(launched).toHaveLength(0);
    pos.close();
  });
});
