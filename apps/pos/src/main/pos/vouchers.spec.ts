import { createHmac } from 'node:crypto';
import { generateCode } from '@dineflow/voucher-core';
import type { TillVoucherCampaign, TillVoucherFeed } from '@dineflow/shared-types';
import { RECEIPT_HEADER, setUpSellingTill } from '../test-helpers.js';
import { receiptDoc } from '../printing/receipt.js';

const KEY = 'ab'.repeat(32);
const MANAGER = { staffId: 'staff0000002', pin: '1357' };
const hash = (code: string) => createHmac('sha256', Buffer.from(KEY, 'hex')).update(code).digest('hex');

const campaign = (c: Partial<TillVoucherCampaign> = {}): TillVoucherCampaign => ({
  id: 'camp00000001',
  name: 'Gift card',
  kind: 'STORED_VALUE',
  promotionId: null,
  startsOn: null,
  expiresOn: null,
  branchIds: [],
  productIds: [],
  categoryIds: [],
  minBillMinor: 0,
  maxPerVisitMinor: null,
  partialUse: true,
  maxUses: null,
  offlinePolicy: 'LIMITED',
  offlineLimitMinor: 100000,
  ...c,
});

const feed = (code: string, c: Partial<TillVoucherCampaign> = {}, balanceMinor = 150000): TillVoucherFeed => ({
  enabled: true,
  hashKey: KEY,
  campaigns: [campaign(c)],
  vouchers: [{ id: 'vouch0000001', campaignId: 'camp00000001', codeHash: hash(code), status: 'ACTIVE', balanceMinor, usesCount: 0, customerId: null, lockedTerminalId: null, startsOn: null, expiresOn: null }],
  truncated: false,
  serverTime: new Date().toISOString(),
});

async function till(c: Partial<TillVoucherCampaign> = {}, balanceMinor?: number) {
  const t = await setUpSellingTill();
  // Cashiers may take vouchers; managers may also override a restriction.
  t.cloud.snapshot.roles = t.cloud.snapshot.roles.map((r) =>
    r.role === 'CASHIER' ? { ...r, permissions: [...r.permissions, 'voucher.redeem'] } : r.role === 'MANAGER' ? { ...r, permissions: [...r.permissions, 'voucher.redeem', 'voucher.override'] } : r,
  );
  const code = generateCode();
  t.cloud.voucherFeed = feed(code, c, balanceMinor);
  await t.pos.checkIn();
  await t.pos.pin.signIn('staff0000001', '2580');
  t.pos.shifts.open(0);
  const biryani = () => t.pos.orders.addLine(t.pos.orders.create({ channel: 'TAKEAWAY' }).id, { productId: 'p-biryani', quantity: 1 });
  return { ...t, code, biryani };
}

describe('Vouchers on the till', () => {
  it('takes a gift voucher offline up to the offline limit, and counts it on the next bill', async () => {
    const { pos, cloud, code, biryani } = await till();
    cloud.mode = 'offline';
    const order = biryani(); // 1,800.00

    const check = await pos.checkVoucher(order.id, code.toLowerCase());
    expect(check).toMatchObject({ ok: true, kind: 'STORED_VALUE', applyMinor: 100000, mode: 'OFFLINE' });
    expect(check.voucher).toMatchObject({ balanceMinor: 150000, campaignName: 'Gift card' });

    const r = await pos.payVoucher(order.id, { code });
    expect(r.order.status).toBe('OPEN');
    expect(r.order.payments).toEqual([expect.objectContaining({ method: 'VOUCHER', amountMinor: 100000, reference: code })]);
    expect(r.order.vouchers).toEqual([expect.objectContaining({ code, kind: 'STORED_VALUE', amountMinor: 100000, mode: 'OFFLINE', reservationKey: null, paymentId: r.order.payments[0]!.id })]);
    await expect(pos.payVoucher(order.id, { code })).rejects.toThrow(/already on this bill/);

    // The rest in cash; the receipt shows only the last 4 characters of the code.
    const paid = await pos.pay(order.id, { method: 'CASH', tenderedMinor: 80000 });
    expect(paid.order.status).toBe('PAID');
    const text = JSON.stringify(receiptDoc(paid.order, { header: RECEIPT_HEADER, currencyCode: 'LKR', taxName: 'VAT', notice: [], cashierName: 'Nimal', timeZone: 'Asia/Colombo', copy: false }));
    expect(text).toContain(`Voucher ****${code.slice(-4)}`);
    expect(text).not.toContain(code);

    // The same till has used its offline allowance for this voucher.
    const next = biryani();
    const again = await pos.checkVoucher(next.id, code);
    expect(again).toMatchObject({ ok: false, reason: 'OFFLINE_LIMIT_REACHED' });
    pos.close();
  });

  it('refuses vouchers it does not know offline, and typing mistakes, in plain words', async () => {
    const { pos, cloud, code, biryani } = await till({ offlinePolicy: 'LIMITED' });
    cloud.mode = 'offline';
    const order = biryani();
    expect(await pos.checkVoucher(order.id, generateCode())).toMatchObject({ ok: false, reason: 'NEEDS_ONLINE' });
    const typo = code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A');
    await expect(pos.payVoucher(order.id, { code: typo })).rejects.toThrow(/check|typed|code/i);
    pos.close();
  });

  it('online: the cloud checks and holds the amount, and the hold key goes with the order', async () => {
    const { pos, cloud, code, biryani } = await till();
    cloud.voucherAnswer = (body, path) => ({
      ok: true,
      kind: 'STORED_VALUE',
      applyMinor: 50000,
      balanceAfterMinor: 0,
      forfeitMinor: 0,
      mode: 'ONLINE',
      warnings: [],
      voucher: { code, displayCode: code, campaignName: 'Gift card', kind: 'STORED_VALUE', promotionId: null, balanceMinor: 50000, expiresOn: null, partialUse: true },
      overridable: false,
      reservationKey: path === 'reserve' ? String(body.idempotencyKey) : null,
    });
    const order = biryani();
    const r = await pos.payVoucher(order.id, { code });
    const reserve = cloud.voucherCalls.find((c) => c.path === 'reserve')!;
    expect(reserve.body).toMatchObject({ code, posOrderId: order.id, billTotalMinor: 180000, dueMinor: 180000, amountMinor: 0 });
    expect(reserve.body.lines).toEqual([expect.objectContaining({ productId: 'p-biryani', amountMinor: 180000 })]);
    expect(r.order.vouchers).toEqual([expect.objectContaining({ mode: 'ONLINE', amountMinor: 50000, reservationKey: reserve.body.idempotencyKey })]);
    pos.close();
  });

  it('a manager PIN overrides a minimum bill, and the override is recorded', async () => {
    const { pos, cloud, code, biryani } = await till({ minBillMinor: 500000 });
    cloud.mode = 'offline';
    const order = biryani();
    const check = await pos.checkVoucher(order.id, code);
    expect(check).toMatchObject({ ok: false, reason: 'MIN_BILL', overridable: true });
    await expect(pos.payVoucher(order.id, { code })).rejects.toMatchObject({ needsApproval: true });
    await expect(pos.payVoucher(order.id, { code, approval: { staffId: MANAGER.staffId, pin: '0000' }, overrideReason: 'regular' })).rejects.toThrow();
    const r = await pos.payVoucher(order.id, { code, approval: MANAGER, overrideReason: 'Regular customer' });
    expect(r.order.vouchers?.[0]).toMatchObject({ overrideBy: MANAGER.staffId, overrideReason: 'Regular customer', amountMinor: 100000 });
    pos.close();
  });

  it('a refund gives the value back to the offline count', async () => {
    const { pos, cloud, code, biryani } = await till({ offlineLimitMinor: 200000 }, 180000);
    cloud.mode = 'offline';
    const order = biryani();
    const r = await pos.payVoucher(order.id, { code });
    expect(r.order.status).toBe('PAID');
    await pos.pin.signIn(MANAGER.staffId, MANAGER.pin);
    await pos.orders.refund(order.id, 'Customer returned the meal');
    await pos.pin.signIn('staff0000001', '2580');
    const next = biryani();
    expect(await pos.checkVoucher(next.id, code)).toMatchObject({ ok: true, applyMinor: 180000 });
    pos.close();
  });

  it('shows the voucher tab only when the plan has vouchers and the person may take them', async () => {
    const { pos, cloud } = await till();
    cloud.features = ['loyalty.basic'];
    await pos.checkIn();
    expect(pos.voucherStatus()).toMatchObject({ enabled: false, canRedeem: false });
    cloud.features = ['voucher.basic'];
    await pos.checkIn();
    expect(pos.voucherStatus()).toMatchObject({ enabled: true, canRedeem: true });
    pos.close();
  });
});
