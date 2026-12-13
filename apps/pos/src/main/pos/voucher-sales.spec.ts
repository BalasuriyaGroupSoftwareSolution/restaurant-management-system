import { fakeNetworkPrinter, setUpSellingTill } from '../test-helpers.js';
import { shiftDoc } from '../printing/receipt.js';
import { RECEIPT_HEADER } from '../test-helpers.js';

const MANAGER = { staffId: 'staff0000002', pin: '1357' };
const ascii = (b: Buffer) => b.toString('latin1');

async function till(options: { cashierMaySell?: boolean } = {}) {
  const t = await setUpSellingTill();
  t.cloud.snapshot.roles = t.cloud.snapshot.roles.map((r) => (r.role === 'CASHIER' && options.cashierMaySell !== false ? { ...r, permissions: [...r.permissions, 'voucher.sell'] } : r));
  t.cloud.voucherFeed = {
    enabled: true,
    hashKey: 'ab'.repeat(32),
    campaigns: [],
    vouchers: [],
    truncated: false,
    serverTime: new Date().toISOString(),
    saleCampaigns: [
      { id: 'camp-gift-5000', name: 'Gift 5,000', faceValueMinor: 500000, expiresOn: '2027-12-31', partialUse: true },
      { id: 'camp-gift-any', name: 'Gift (any amount)', faceValueMinor: null, expiresOn: null, partialUse: false },
    ],
  };
  const printer = await fakeNetworkPrinter();
  await t.pos.pin.signIn('staff0000002', '1357');
  expect(t.pos.setPrinter({ type: 'NETWORK', host: '127.0.0.1', port: printer.port, columns: 48 }).ok).toBe(true);
  await t.pos.checkIn();
  await t.pos.pin.signIn('staff0000001', '2580');
  return { ...t, printer };
}

describe('Gift vouchers sold on the till', () => {
  it('sells for cash: the Cloud makes the code, the slip prints, the drawer opens and the cash is expected at close', async () => {
    const { pos, cloud, printer } = await till();
    expect(pos.giftVoucherSaleStatus()).toMatchObject({ enabled: true, canSell: true });
    await expect(pos.sellGiftVoucher({ campaignId: 'camp-gift-5000', amountMinor: 500000, method: 'CASH' })).rejects.toThrow(/Open a shift/);
    pos.shifts.open(1000_00);

    await expect(pos.sellGiftVoucher({ campaignId: 'camp-gift-5000', amountMinor: 400000, method: 'CASH' })).rejects.toThrow(/for its value only/);
    const sold = await pos.sellGiftVoucher({ campaignId: 'camp-gift-5000', amountMinor: 500000, method: 'CASH', issuedTo: 'Saman' });
    expect(sold.sale).toMatchObject({ status: 'SOLD', amountMinor: 500000, method: 'CASH', codeLast4: sold.voucher.code.slice(-4), expiresOn: '2027-12-31' });
    expect(sold.printed).toBe(true);
    expect([...cloud.voucherSales.values()][0]!.body).toMatchObject({ saleId: sold.sale.id, campaignId: 'camp-gift-5000', amountMinor: 500000, method: 'CASH', staffMemberId: 'staff0000001', issuedTo: 'Saman' });

    await printer.settle();
    const slip = ascii(printer.jobs[0]!);
    expect(slip).toContain('GIFT VOUCHER');
    expect(slip).toContain(sold.voucher.displayCode);
    expect(slip).toContain('2027-12-31');
    expect(slip).toContain('This is not a tax invoice.');
    expect(slip).toContain('\x1bp'); // cash: the drawer opens

    // Only the last 4 characters stay on the till.
    const row = pos.database.prepare('SELECT * FROM voucher_sales').get() as Record<string, unknown>;
    expect(JSON.stringify(row)).not.toContain(sold.voucher.code);

    // Not a sale: the shift's sales stay 0, but the cash is in the drawer.
    const shift = pos.shifts.current()!;
    expect(shift.totals.salesMinor).toBe(0);
    expect(shift.totals.giftVoucherSales).toEqual({ count: 1, cashMinor: 500000, cardMinor: 0 });
    expect(shift.totals.expectedCashMinor).toBe(1000_00 + 500000);
    const z = JSON.stringify(shiftDoc(shift, { header: RECEIPT_HEADER, currencyCode: 'LKR', timeZone: 'Asia/Colombo', tillCode: 'T1' }));
    expect(z).toContain('Gift vouchers sold: 1 (not sales)');

    // Card: any-amount campaign, no drawer; not in expected cash.
    const card = await pos.sellGiftVoucher({ campaignId: 'camp-gift-any', amountMinor: 250000, method: 'CARD' });
    expect(card.sale.method).toBe('CARD');
    expect(pos.shifts.current()!.totals).toMatchObject({ giftVoucherSales: { count: 2, cashMinor: 500000, cardMinor: 250000 }, expectedCashMinor: 1000_00 + 500000 });
    expect(pos.giftVoucherSales().map((s) => s.id)).toEqual([card.sale.id, sold.sale.id]);
    pos.close();
    printer.close();
  });

  it('needs the permission and the internet, and never sells offline', async () => {
    const { pos, cloud, printer } = await till({ cashierMaySell: false });
    pos.shifts.open(0);
    expect(pos.giftVoucherSaleStatus()).toMatchObject({ enabled: true, canSell: false });
    await expect(pos.sellGiftVoucher({ campaignId: 'camp-gift-5000', amountMinor: 500000, method: 'CASH' })).rejects.toThrow(/permission/);
    cloud.snapshot.roles = cloud.snapshot.roles.map((r) => (r.role === 'CASHIER' ? { ...r, permissions: [...r.permissions, 'voucher.sell'] } : r));
    await pos.checkIn();
    await pos.pin.signIn('staff0000001', '2580');
    cloud.mode = 'offline';
    await pos.checkIn();
    await expect(pos.sellGiftVoucher({ campaignId: 'camp-gift-5000', amountMinor: 500000, method: 'CASH' })).rejects.toThrow(/needs the internet/);
    expect(cloud.voucherSales.size).toBe(0);
    pos.close();
    printer.close();
  });

  it('a lost answer leaves the sale waiting; trying again gets the same voucher, and cancelling tells the Cloud', async () => {
    const { pos, cloud, printer } = await till();
    pos.shifts.open(0);
    cloud.voucherSaleMode = 'lose-answer';
    let pendingId = '';
    await pos.sellGiftVoucher({ campaignId: 'camp-gift-any', amountMinor: 100000, method: 'CASH' }).catch((e: { saleId: string; message: string }) => {
      expect(e.message).toMatch(/not confirmed/);
      pendingId = e.saleId;
    });
    expect(pendingId).not.toBe('');
    expect(pos.giftVoucherSales()).toEqual([expect.objectContaining({ id: pendingId, status: 'PENDING' })]);
    expect(pos.shifts.current()!.totals.giftVoucherSales).toEqual({ count: 0, cashMinor: 0, cardMinor: 0 });

    const again = await pos.sellGiftVoucher({ campaignId: '', amountMinor: 0, method: 'CASH', retrySaleId: pendingId });
    expect(again.sale).toMatchObject({ id: pendingId, status: 'SOLD' });
    expect(cloud.voucherSales.size).toBe(1);

    // Another lost answer, then the cashier gives up: the Cloud is told at the next sync.
    cloud.voucherSaleMode = 'lose-answer';
    const second = await pos.sellGiftVoucher({ campaignId: 'camp-gift-any', amountMinor: 50000, method: 'CARD' }).catch((e: { saleId: string }) => e.saleId);
    expect(typeof second).toBe('string');
    pos.abandonGiftVoucherSale(second as string);
    expect(cloud.voucherSales.get(second as string)!.status).toBe('VALID');
    await pos.checkIn();
    expect(cloud.voucherSales.get(second as string)!.status).toBe('VOIDED');
    expect(pos.database.prepare('SELECT cloud_cleared FROM voucher_sales WHERE id = ?').get(second)).toEqual({ cloud_cleared: 1 });
    pos.close();
    printer.close();
  });

  it('takes back an untouched sale with a manager PIN; a used voucher cannot be taken back', async () => {
    const { pos, cloud, printer } = await till();
    pos.shifts.open(0);
    const sold = await pos.sellGiftVoucher({ campaignId: 'camp-gift-any', amountMinor: 300000, method: 'CASH' });
    const used = await pos.sellGiftVoucher({ campaignId: 'camp-gift-any', amountMinor: 200000, method: 'CASH' });

    await expect(pos.voidGiftVoucherSale(sold.sale.id, 'Wrong amount')).rejects.toMatchObject({ needsApproval: true });
    await expect(pos.voidGiftVoucherSale(sold.sale.id, 'Wrong amount', { ...MANAGER, pin: '0000' })).rejects.toThrow(/Wrong PIN/);
    const back = await pos.voidGiftVoucherSale(sold.sale.id, 'Wrong amount', MANAGER);
    expect(back).toMatchObject({ status: 'VOIDED', voidReason: 'Wrong amount' });
    expect(cloud.voucherSales.get(sold.sale.id)!.status).toBe('VOIDED');
    expect(pos.shifts.current()!.totals.giftVoucherSales).toEqual({ count: 1, cashMinor: 200000, cardMinor: 0 });
    const log = pos.database.prepare(`SELECT staff_id, detail FROM audit_log WHERE action = 'voucher.sale_voided'`).get() as { staff_id: string; detail: string };
    expect(log.staff_id).toBe('staff0000001');
    expect(JSON.parse(log.detail)).toMatchObject({ approvedBy: 'staff0000002', amountMinor: 300000 });

    cloud.voucherSaleMode = 'used';
    await expect(pos.voidGiftVoucherSale(used.sale.id, 'Changed mind', MANAGER)).rejects.toThrow(/already been used/);
    expect(pos.giftVoucherSales().find((s) => s.id === used.sale.id)!.status).toBe('SOLD');
    pos.close();
    printer.close();
  });
});
