import { describe, expect, it } from 'vitest';
import { loyaltyProblems, pointsEarned, tierFor } from './loyalty.service.js';

const program = { enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 100, maxRedeemBp: 5000, tiers: [] };

describe('loyalty points', () => {
  it('earns whole points on what was paid, times the tier rate', () => {
    expect(pointsEarned(135000, 10000)).toBe(13); // LKR 1,350 at LKR 100 a point
    expect(pointsEarned(9999, 10000)).toBe(0);
    expect(pointsEarned(0, 10000)).toBe(0);
    expect(pointsEarned(-5000, 10000)).toBe(0);
    expect(pointsEarned(135000, 10000, 15000)).toBe(19); // x1.5: 13 -> 19 (rounded down)
  });

  it('puts the customer in the highest tier their spend reaches', () => {
    const tiers = [
      { key: 'SILVER', name: 'Silver', minSpendMinor: 100000, earnBp: 12000 },
      { key: 'GOLD', name: 'Gold', minSpendMinor: 500000, earnBp: 15000 },
    ];
    expect(tierFor(tiers, 50000)).toBeNull();
    expect(tierFor(tiers, 100000)?.key).toBe('SILVER');
    expect(tierFor(tiers, 900000)?.key).toBe('GOLD');
    expect(tierFor([], 900000)).toBeNull();
  });

  it('checks the settings and says what is wrong', () => {
    expect(loyaltyProblems(program)).toEqual([]);
    expect(loyaltyProblems({ ...program, spendPerPointMinor: 0, maxRedeemBp: 20000 })).toEqual(['Spend for one point must be more than 0', 'Share of an order payable by points must be 1% to 100%']);
    const bad = loyaltyProblems({
      ...program,
      tiers: [
        { key: 'GOLD', name: 'Gold', minSpendMinor: 1, earnBp: 10000 },
        { key: 'GOLD', name: '', minSpendMinor: -1, earnBp: 90000 },
      ],
    });
    expect(bad).toContain('Tier code GOLD is used twice');
    expect(bad).toContain('Each tier needs a name (up to 40 letters)');
    expect(bad.some((p) => p.includes('points rate'))).toBe(true);
  });
});
