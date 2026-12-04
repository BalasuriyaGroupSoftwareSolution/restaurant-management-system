import { setUpSellingTill } from '../test-helpers.js';

const outboxRows = (pos: Awaited<ReturnType<typeof setUpSellingTill>>['pos']) =>
  pos.database.prepare('SELECT seq, status, attempts, last_error FROM outbox ORDER BY seq').all() as {
    seq: number;
    status: string;
    attempts: number;
    last_error: string | null;
  }[];

describe('Sending orders to the cloud', () => {
  it('keeps orders taken offline and sends them all, oldest first, when the internet is back', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    cloud.mode = 'offline';
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const o = pos.orders.create({ channel: 'TAKEAWAY' });
      pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: i + 1 });
      ids.push(o.id);
    }
    expect((await pos.pushOutbox()).ok).toBe(false);
    expect(pos.state().outbox).toMatchObject({ pending: 10, rejected: 0 });
    expect(pos.state().canSell).toBe(true); // selling goes on offline

    cloud.mode = 'ok';
    clock.now += 60_000;
    expect((await pos.pushOutbox()).ok).toBe(true);
    expect(pos.state().outbox).toMatchObject({ pending: 0, rejected: 0, oldestPendingAt: null });
    expect(outboxRows(pos).every((r) => r.status === 'SYNCED')).toBe(true);
    expect([...cloud.received.values()].map((e) => e.createdAt)).toEqual([...cloud.received.values()].map((e) => e.createdAt).sort());
    for (const [i, id] of ids.entries()) expect(cloud.orders.get(id)).toMatchObject({ version: 2, totalMinor: 180000 * (i + 1) });
    pos.close();
  });

  it('does not apply anything twice when the answer is lost on the way back', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    cloud.mode = 'loseAnswer';
    await pos.pushOutbox();
    expect(cloud.received.size).toBe(2); // the cloud saved them...
    expect(pos.state().outbox.pending).toBe(2); // ...but the till did not hear back, so they are still waiting

    clock.now += 10_000;
    await pos.pushOutbox();
    expect(pos.state().outbox.pending).toBe(0);
    expect([...cloud.applied.values()]).toEqual([1, 1]);
    pos.close();
  });

  it('waits longer after each failed try, up to 5 minutes', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    pos.orders.create({ channel: 'TAKEAWAY' });
    cloud.mode = 'offline';
    const pushCalls = () => cloud.calls.filter((c) => c.endsWith('/sync/push')).length;
    const tries: number[] = [];
    for (let second = 0; second < 700; second++) {
      const before = pushCalls();
      await pos.pushOutbox();
      if (pushCalls() > before) tries.push(second);
      clock.now += 1_000;
    }
    const gaps = tries.slice(1).map((t, i) => t - tries[i]!);
    expect(gaps.slice(0, 6)).toEqual([5, 10, 20, 40, 80, 160]);
    expect(Math.max(...gaps)).toBe(300);
    pos.close();
  });

  it('sends a big backlog in batches of at most 50', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    cloud.mode = 'offline';
    for (let i = 0; i < 60; i++) {
      const o = pos.orders.create({ channel: 'TAKEAWAY' });
      pos.orders.addLine(o.id, { productId: 'p-tea', variantId: 'v-tea-small', quantity: 1 });
    }
    cloud.mode = 'ok';
    clock.now += 600_000;
    await pos.pushOutbox();
    expect(cloud.pushBatches).toEqual([50, 50, 20]);
    expect(pos.state().outbox.pending).toBe(0);
    pos.close();
  });

  it('keeps an entry the cloud refuses, with the reason, and does not send it again', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    pos.orders.create({ channel: 'TAKEAWAY' });
    pos.database.prepare(`UPDATE outbox SET payload = json_set(payload, '$.receiptNo', 'T9-000001')`).run();
    await pos.pushOutbox();
    expect(pos.state().outbox).toMatchObject({ pending: 0, rejected: 1 });
    expect(outboxRows(pos)[0]).toMatchObject({ status: 'REJECTED', last_error: 'Receipt was not numbered by this till' });
    clock.now += 600_000;
    await pos.pushOutbox();
    expect(cloud.pushBatches).toEqual([1]);
    pos.close();
  });

  it('after a backup restore, resends safely and never reuses a receipt number', async () => {
    const { pos, cloud, clock } = await setUpSellingTill();
    pos.orders.create({ channel: 'TAKEAWAY' }); // T1-000001
    await pos.pushOutbox();
    expect(pos.backupNow().ok).toBe(true);
    clock.now += 2_000;
    pos.orders.create({ channel: 'TAKEAWAY' }); // T1-000002
    pos.orders.create({ channel: 'TAKEAWAY' }); // T1-000003
    await pos.pushOutbox();
    expect(cloud.orders.size).toBe(3);

    const [backup] = pos.listBackups();
    await pos.pin.signIn('staff0000002', '1357');
    expect(pos.restore(backup!.file).ok).toBe(true);
    expect(pos.state().blocks).toContain('RESYNC_AFTER_RESTORE');
    expect((await pos.checkIn()).ok).toBe(true);
    expect(pos.state().blocks).not.toContain('RESYNC_AFTER_RESTORE');

    await pos.pin.signIn('staff0000001', '2580');
    expect(pos.orders.create({ channel: 'TAKEAWAY' }).receiptNo).toBe('T1-000004');
    pos.close();
  });
});
