import { describe, expect, it } from 'vitest';
import { promotionProblems } from '@dineflow/promotion-core';
import { addDays, daysToBirthday, suggestFor, type CustomerFacts } from './recommendation-rules.js';

const NOW = new Date('2026-12-04T05:00:00Z');
const TODAY = '2026-12-04';
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const facts = (f: Partial<CustomerFacts>): CustomerFacts => ({
  customerId: 'cust00000001',
  name: 'Saman Perera',
  dateOfBirth: null,
  orders: 9,
  averageOrderMinor: 300_000,
  lastPurchaseAt: daysAgo(5),
  averageDaysBetweenVisits: 10,
  favouriteProducts: [{ id: 'p-rice', name: 'Chicken fried rice', quantity: 12, orders: 8 }],
  ...f,
});
const price = (id: string) => (id === 'p-rice' ? 135_000 : null);
const kinds = (f: Partial<CustomerFacts>, today = TODAY, now = NOW) => suggestFor(facts(f), today, now, price).map((s) => s.kind);

describe('offer suggestions', () => {
  it('suggests 10% off the favourite item, with a written reason and its cost', () => {
    const [s] = suggestFor(facts({}), TODAY, NOW, price);
    expect(s).toMatchObject({ kind: 'FAVOURITE_ITEM', reason: 'Bought Chicken fried rice in 8 of 9 orders' });
    expect(s!.proposal).toMatchObject({ customerIds: ['cust00000001'], startsOn: TODAY, endsOn: '2027-01-02', maxPerCustomer: 3, reward: { kind: 'DISCOUNT', scope: 'ITEMS', targets: [{ productId: 'p-rice' }], percentBp: 1000 } });
    // 1.5 plates a visit x LKR 1,350 x 10% = LKR 202.50, about 3 visits in 30 days.
    expect(s!.basis).toMatchObject({ usualQuantity: 1.5, costPerVisitMinor: 20_250, expectedVisits30Days: 3 });
    expect(s!.estimatedCostMinor).toBe(60_750);
  });

  it('every suggested promotion passes the promotion rules check', () => {
    const all = suggestFor(facts({ lastPurchaseAt: daysAgo(50), dateOfBirth: '1990-12-10' }), TODAY, NOW, price);
    expect(all.map((s) => s.kind)).toEqual(['FAVOURITE_ITEM', 'WIN_BACK', 'BIRTHDAY']);
    for (const s of all) expect(promotionProblems({ id: 'x', version: 1, ...(s.proposal as unknown as object) } as never)).toEqual([]);
  });

  it('needs enough data: no suggestions under 3 paid orders', () => {
    expect(kinds({ orders: 2, favouriteProducts: [{ id: 'p-rice', name: 'Rice', quantity: 2, orders: 2 }] })).toEqual([]);
    expect(kinds({ favouriteProducts: [{ id: 'p-rice', name: 'Rice', quantity: 2, orders: 2 }] })).toEqual([]);
  });

  it('no favourite-item offer for an item no longer sold, or a customer who stopped coming', () => {
    expect(kinds({ favouriteProducts: [{ id: 'p-gone', name: 'Old dish', quantity: 9, orders: 9 }] })).toEqual([]);
    expect(kinds({ lastPurchaseAt: daysAgo(61) })).toEqual(['WIN_BACK']);
  });

  it('win back only between 45 and 120 days away', () => {
    expect(kinds({ lastPurchaseAt: daysAgo(44) })).toEqual(['FAVOURITE_ITEM']);
    expect(kinds({ lastPurchaseAt: daysAgo(45) })).toEqual(['FAVOURITE_ITEM', 'WIN_BACK']);
    expect(kinds({ lastPurchaseAt: daysAgo(121) })).toEqual([]);
    const [s] = suggestFor(facts({ lastPurchaseAt: daysAgo(80) }), TODAY, NOW, price);
    expect(s).toMatchObject({ reason: 'Came 9 times, but not for 80 days', estimatedCostMinor: 45_000, proposal: { maxPerCustomer: 1, reward: { scope: 'ORDER', percentBp: 1500 } } });
  });

  it('birthday in the next 14 days, valid until a week after it', () => {
    const [s] = suggestFor(facts({ favouriteProducts: [], dateOfBirth: '1990-12-10' }), TODAY, NOW, price);
    expect(s).toMatchObject({ kind: 'BIRTHDAY', reason: 'Birthday in 6 days (12-10)', proposal: { startsOn: TODAY, endsOn: '2026-12-17' } });
    expect(kinds({ favouriteProducts: [], dateOfBirth: '1990-12-19' })).toEqual([]);
    expect(kinds({ favouriteProducts: [], dateOfBirth: '1990-12-04' })).toEqual(['BIRTHDAY']);
  });

  it('works out days to a birthday across the new year and for 29 February', () => {
    expect(daysToBirthday('1990-01-02', '2026-12-30')).toBe(3);
    expect(daysToBirthday('2000-02-29', '2027-02-20')).toBe(8); // 28 Feb in 2027
    expect(daysToBirthday('2000-02-29', '2028-02-20')).toBe(9);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});
