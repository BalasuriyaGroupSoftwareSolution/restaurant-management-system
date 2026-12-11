import { describe, expect, it } from 'vitest';
import { localHourAndWeekday, purchaseStats, type PurchaseOrder } from './customer-stats.js';

const line = (productId: string, name: string, quantity = 1) => ({ productId, name, quantity, voidedAt: null, lineDiscountMinor: 0 });
const order = (o: Partial<PurchaseOrder> & { businessDate: string }): PurchaseOrder => ({
  status: 'PAID',
  totalMinor: 1000,
  discountMinor: 0,
  at: new Date(`${o.businessDate}T12:00:00Z`),
  hour: 18,
  weekday: 5,
  lines: [line('p1', 'Chicken Fried Rice')],
  ...o,
});

describe('purchaseStats', () => {
  it('counts only paid orders as purchases', () => {
    const s = purchaseStats([
      order({ businessDate: '2026-12-01', totalMinor: 2000 }),
      order({ businessDate: '2026-12-03', totalMinor: 1000, status: 'VOIDED' }),
      order({ businessDate: '2026-12-04', totalMinor: 1500, status: 'REFUNDED' }),
      order({ businessDate: '2026-12-05', totalMinor: 3000, status: 'OPEN' }),
      order({ businessDate: '2026-12-06', totalMinor: 4000, status: 'SENT_TO_KITCHEN' }),
      order({ businessDate: '2026-12-07', totalMinor: 1000 }),
    ]);
    expect(s.orders).toBe(2);
    expect(s.totalSpendMinor).toBe(3000);
    expect(s.averageOrderMinor).toBe(1500);
    expect(s.refundedOrders).toBe(1);
    expect(s.refundedMinor).toBe(1500);
    expect(s.firstPurchaseAt).toBe('2026-12-01T12:00:00.000Z');
    expect(s.lastPurchaseAt).toBe('2026-12-07T12:00:00.000Z');
    expect(s.visitDays).toBe(2);
    expect(s.averageDaysBetweenVisits).toBe(6);
  });

  it('ranks favourite products by orders, then quantity, ignoring voided lines', () => {
    const s = purchaseStats([
      order({ businessDate: '2026-12-01', lines: [line('p1', 'Rice', 1), line('p2', 'Kottu', 5)] }),
      order({ businessDate: '2026-12-02', lines: [line('p1', 'Rice', 1), { ...line('p2', 'Kottu', 9), voidedAt: '2026-12-02T10:00:00Z' }] }),
      order({ businessDate: '2026-12-03', lines: [line('p3', 'Soup', 1)] }),
    ]);
    expect(s.favouriteProducts.map((p) => [p.id, p.orders, p.quantity])).toEqual([
      ['p1', 2, 2],
      ['p2', 1, 5],
      ['p3', 1, 1],
    ]);
  });

  it('gives empty figures for a customer with no purchases', () => {
    const s = purchaseStats([order({ businessDate: '2026-12-01', status: 'VOIDED' })]);
    expect(s).toMatchObject({ orders: 0, totalSpendMinor: 0, averageOrderMinor: 0, firstPurchaseAt: null, usualHour: null, averageDaysBetweenVisits: null });
  });

  it('finds the usual hour and weekday deterministically', () => {
    const s = purchaseStats([
      order({ businessDate: '2026-12-01', hour: 13, weekday: 2 }),
      order({ businessDate: '2026-12-02', hour: 19, weekday: 3 }),
      order({ businessDate: '2026-12-03', hour: 19, weekday: 2 }),
    ]);
    expect(s.usualHour).toBe(19);
    expect(s.usualWeekday).toBe(2);
  });

  it('reads hours in the branch time zone', () => {
    // 2026-12-11 13:30 UTC is 19:00 on a Friday in Colombo.
    expect(localHourAndWeekday(new Date('2026-12-11T13:30:00Z'), 'Asia/Colombo')).toEqual({ hour: 19, weekday: 5 });
  });
});
