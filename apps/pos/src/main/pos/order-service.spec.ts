import { fork } from 'node:child_process';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { keyStore, PRODUCT_BASE, setUpSellingTill } from '../test-helpers.js';
import { openPosDatabase } from '../db/database.js';

const KUMARI = 'staff0000002'; // MANAGER
const NIMAL = 'staff0000001'; // CASHIER, max 10% discount, no void-after-send

const setUp = () => setUpSellingTill();

describe('Order taking', () => {
  it('takes a dine-in order with sizes and extras, priced by the shared tax engine', async () => {
    const { pos } = await setUp();
    let order = pos.orders.create({ channel: 'DINE_IN', tableLabel: 'T5', guests: 2 });
    expect(order.receiptNo).toBe('T1-000001');
    expect(order.businessDate).toBe('2026-12-04');

    expect(() => pos.orders.addLine(order.id, { productId: 'p-tea', quantity: 1 })).toThrow(/size/);
    expect(() => pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 1, modifierIds: ['nope'] })).toThrow(/extra/);
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 2, modifierIds: ['mod-egg'], note: 'no chilli' });
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 1 });
    const [rice, tea] = order.lines;
    expect(rice).toMatchObject({ name: 'Fried rice', unitPriceMinor: 135000, quantity: 2, note: 'no chilli' });
    expect(rice?.modifiers).toEqual([{ id: 'mod-egg', name: 'Egg', priceMinor: 15000 }]);
    expect(tea).toMatchObject({ name: 'Tea', variantName: 'Large', unitPriceMinor: 35000 });
    // 2 x 1,350.00 + 350.00 = 3,050.00 incl. 18% VAT: tax = 3,050 x 18/118 = 465.2542 -> 465.25
    expect(order).toMatchObject({ totalMinor: 305000, taxMinor: 46525, netMinor: 258475, packVersion: 'lk-2026.12.1' });
    expect(pos.orders.listOpen()).toHaveLength(1);
    pos.close();
  });

  it('starts walk-in orders with no customer or table, so the cashier can sell straight away', async () => {
    const { pos } = await setUp();
    const takeaway = pos.orders.create({ channel: 'TAKEAWAY' });
    const dineIn = pos.orders.create({ channel: 'DINE_IN' });
    expect(takeaway).toMatchObject({ customerName: null, tableLabel: null, status: 'OPEN' });
    expect(dineIn).toMatchObject({ channel: 'DINE_IN', tableLabel: null });
    expect(() => pos.orders.create({ channel: 'DELIVERY' })).toThrow(/phone/);
    // Details can still be added later, e.g. a table once the guests sit down.
    expect(pos.orders.updateDetails(dineIn.id, { channel: 'DINE_IN', tableLabel: 'T2' }).tableLabel).toBe('T2');
    pos.close();
  });

  it('sells a type and portion combination at its own price', async () => {
    const { pos, cloud } = await setUp();
    cloud.change({ entity: 'product', row: { ...PRODUCT_BASE, id: 'p-kottu', categoryId: 'cat-rice', name: 'Kottu', priceMinor: 0, sortOrder: 3, option1Name: 'Type', option2Name: 'Portion' } });
    cloud.change({ entity: 'product_variant', row: { id: 'v-k-cn', productId: 'p-kottu', name: 'Chicken · Normal', priceMinor: 90000, sortOrder: 0, option1: 'Chicken', option2: 'Normal', archivedAt: null } });
    cloud.change({ entity: 'product_variant', row: { id: 'v-k-cf', productId: 'p-kottu', name: 'Chicken · Full', priceMinor: 145000, sortOrder: 1, option1: 'Chicken', option2: 'Full', archivedAt: null } });
    await pos.pullMenu();
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-kottu', variantId: 'v-k-cf', quantity: 2 });
    expect(order.lines[0]).toMatchObject({ name: 'Kottu', variantName: 'Chicken · Full', unitPriceMinor: 145000 });
    // 2 x 1,450.00 = 2,900.00 incl. 18% VAT: tax = 2,900 x 18/118 = 442.37
    expect(order).toMatchObject({ totalMinor: 290000, taxMinor: 44237 });
    pos.close();
  });

  it('keeps the price it was sold at when the menu changes later', async () => {
    const { pos, cloud } = await setUp();
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    cloud.change({
      entity: 'product',
      row: { id: 'p-biryani', categoryId: 'cat-rice', name: 'Biryani', description: null, sku: null, barcode: null, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', priceMinor: 250000, sortOrder: 1, kitchenStation: null, archivedAt: null, modifierGroupIds: [] },
    });
    await pos.pullMenu();
    order = pos.orders.updateLine(order.id, order.lines[0]!.id, { quantity: 2 });
    expect(order.lines[0]?.unitPriceMinor).toBe(180000);
    expect(order.totalMinor).toBe(360000);
    const next = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(next.lines[1]?.unitPriceMinor).toBe(250000);
    pos.close();
  });

  it('needs a manager PIN for big discounts and for voids after sending to the kitchen', async () => {
    const { pos } = await setUp();
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });

    order = await pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 1000 }); // 10%: cashier may
    expect(order.totalMinor).toBe(162000);
    await expect(pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 2000 })).rejects.toMatchObject({ needsApproval: true });
    await expect(pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 2000 }, { staffId: KUMARI, pin: '0000' })).rejects.toThrow(/Wrong PIN/);
    order = await pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 2000 }, { staffId: KUMARI, pin: '1357' });
    expect(order.totalMinor).toBe(144000);
    expect(pos.pin.current()?.staffId).toBe(NIMAL); // the manager approved; the cashier is still signed in

    order = pos.orders.sendToKitchen(order.id);
    expect(order.status).toBe('SENT_TO_KITCHEN');
    expect(() => pos.orders.updateLine(order.id, order.lines[0]!.id, { quantity: 3 })).toThrow(/already sent/);
    await expect(pos.orders.voidLine(order.id, order.lines[0]!.id, 'Customer left')).rejects.toMatchObject({ needsApproval: true });
    order = await pos.orders.voidLine(order.id, order.lines[0]!.id, 'Customer left', { staffId: KUMARI, pin: '1357' });
    expect(order.lines[0]?.voidedAt).not.toBeNull();
    expect(order.totalMinor).toBe(0);
    const audit = pos.database.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'order.%'").all() as { action: string; detail: string }[];
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['order.discount', 'order.line_voided']));
    expect(audit.find((a) => a.action === 'order.line_voided')?.detail).toContain(KUMARI);
    pos.close();
  });

  it('writes an outbox entry with every change, in the same transaction', async () => {
    const { pos } = await setUp();
    let order = pos.orders.create({ channel: 'DELIVERY', customerPhone: '0771234567', deliveryAddress: '5 Lake Rd, Kandy' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    const outbox = pos.database.prepare('SELECT type, payload, idempotency_key, status FROM outbox ORDER BY seq').all() as {
      type: string;
      payload: string;
      idempotency_key: string;
      status: string;
    }[];
    expect(outbox.map((o) => o.type)).toEqual(['order.created', 'order.line_added', 'order.sent_to_kitchen']);
    expect(outbox.every((o) => o.status === 'PENDING')).toBe(true);
    expect(new Set(outbox.map((o) => o.idempotency_key)).size).toBe(3);
    expect(JSON.parse(outbox[2]!.payload)).toMatchObject({ id: order.id, version: 3, status: 'SENT_TO_KITCHEN', totalMinor: 180000 });
    pos.close();
  });

  it('refuses to take orders while selling is paused', async () => {
    const { pos, cloud, clock } = await setUp();
    cloud.mode = 'offline';
    clock.now += 73 * 3_600_000;
    expect(() => pos.orders.create({ channel: 'TAKEAWAY' })).toThrow(/paused/);
    pos.close();
  });

  it('50 orders taken offline survive the app being killed', { timeout: 30_000 }, async () => {
    const { pos, cloud, dir, protector } = await setUp();
    cloud.mode = 'offline';
    pos.close();
    const key = keyStore(dir, protector).databaseKey();

    // A separate process takes 50 orders offline, then is killed without closing anything.
    const script = join(dir, 'take-orders.mjs');
    writeFileSync(
      script,
      `
      import Database from '${pathToFileURL(createRequire(import.meta.url).resolve('better-sqlite3-multiple-ciphers')).href}';
      const db = new Database(process.argv[2]);
      db.pragma("cipher='sqlcipher'"); db.pragma('legacy=4'); db.pragma(\`key="x'\${process.argv[3]}'"\`);
      db.pragma('journal_mode = WAL'); db.pragma('synchronous = FULL');
      for (let i = 1; i <= 50; i++) {
        db.transaction(() => {
          db.prepare(\`INSERT INTO orders (id, receipt_no, status, channel, net_minor, tax_minor, total_minor, discount_minor, tax_breakdown,
            pack_version, business_date, opened_by, opened_at, updated_at, version)
            VALUES (?, ?, 'OPEN', 'TAKEAWAY', 0, 0, 1000, 0, '[]', 'lk', '2026-12-04', 's', 'now', 'now', 1)\`).run('o' + i, 'K-' + i);
          db.prepare(\`INSERT INTO outbox (idempotency_key, type, aggregate_id, payload, created_at) VALUES (?, 'order.created', ?, '{}', 'now')\`).run('k' + i, 'o' + i);
        })();
      }
      process.send('done');
      setInterval(() => {}, 1000);
      `,
    );
    const child = fork(script, [join(dir, 'pos.db'), key], { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let err = '';
    child.stderr?.on('data', (d) => (err += String(d)));
    child.on('exit', (code) => { if (code) throw new Error(err); });
    await new Promise<void>((resolve) => child.on('message', () => resolve()));
    child.kill('SIGKILL');
    await new Promise((r) => child.on('exit', r));

    const db = openPosDatabase(join(dir, 'pos.db'), key);
    expect((db.prepare("SELECT count(*) AS n FROM orders WHERE id LIKE 'o%'").get() as { n: number }).n).toBe(50);
    expect((db.prepare("SELECT count(*) AS n FROM outbox WHERE aggregate_id LIKE 'o%'").get() as { n: number }).n).toBe(50);
    db.close();
  });
});
