import { describe, expect, it } from 'vitest';
import { decide, isLive, limitOf, usagePeriod, type RuleInput } from './entitlement-rules.js';

const NOW = new Date('2026-12-20T10:00:00Z');
const input = (over: Partial<RuleInput> = {}): RuleInput => ({
  key: 'voucher.bulk_generation',
  feature: { active: true },
  subscriptionStatus: 'ACTIVE',
  planLimits: null,
  tenantFeature: null,
  now: NOW,
  ...over,
});
const addon = (over: Partial<NonNullable<RuleInput['tenantFeature']>> = {}) => ({ status: 'ACTIVE', source: 'ADDON', endsAt: null, limits: {}, ...over });

describe('decide', () => {
  it('in the plan: on, with the plan limits', () => {
    expect(decide(input({ planLimits: { maxBatchSize: 5000 } }))).toMatchObject({ allowed: true, source: 'PLAN', limits: { maxBatchSize: 5000 } });
  });

  it('not in the plan and no add-on: off', () => {
    expect(decide(input())).toMatchObject({ allowed: false, reason: 'NOT_IN_PLAN' });
  });

  it('an active add-on switches it on; its limits win over the plan', () => {
    expect(decide(input({ planLimits: { maxBatchSize: 500, monthlyVouchers: 1000 }, tenantFeature: addon({ limits: { maxBatchSize: 2000 } }) }))).toMatchObject({
      allowed: true,
      source: 'ADDON',
      limits: { maxBatchSize: 2000, monthlyVouchers: 1000 },
    });
  });

  it('a trial works until it ends, then not', () => {
    const live = decide(input({ tenantFeature: addon({ source: 'TRIAL', endsAt: new Date('2026-12-25T00:00:00Z') }) }));
    expect(live).toMatchObject({ allowed: true, source: 'TRIAL', endsAt: '2026-12-25T00:00:00.000Z' });
    expect(decide(input({ tenantFeature: addon({ source: 'TRIAL', endsAt: new Date('2026-12-19T00:00:00Z') }) }))).toMatchObject({ allowed: false });
  });

  it('a request, approval or rejection does not switch it on', () => {
    for (const status of ['REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED']) {
      expect(decide(input({ tenantFeature: addon({ status }) })).allowed, status).toBe(false);
    }
  });

  it('suspended by Balasuriya Group: off even when the plan has it', () => {
    expect(decide(input({ planLimits: {}, tenantFeature: addon({ status: 'SUSPENDED' }) }))).toMatchObject({ allowed: false, reason: 'SUSPENDED' });
  });

  it('suspended or cancelled subscription: off; trial and past due: on', () => {
    for (const s of ['SUSPENDED', 'CANCELLED']) expect(decide(input({ subscriptionStatus: s, planLimits: {} }))).toMatchObject({ allowed: false, reason: 'SUBSCRIPTION_INACTIVE' });
    for (const s of ['TRIAL', 'PAST_DUE']) expect(decide(input({ subscriptionStatus: s, planLimits: {} })).allowed).toBe(true);
  });

  it('no subscription at all (old data): on, no limits', () => {
    expect(decide(input({ subscriptionStatus: null }))).toMatchObject({ allowed: true, source: 'NO_SUBSCRIPTION', limits: {} });
  });

  it('unknown or retired feature: off for everyone', () => {
    expect(decide(input({ feature: null, subscriptionStatus: null }))).toMatchObject({ allowed: false, reason: 'UNKNOWN_FEATURE' });
    expect(decide(input({ feature: { active: false }, planLimits: {} }))).toMatchObject({ allowed: false, reason: 'FEATURE_RETIRED' });
  });
});

describe('helpers', () => {
  it('limitOf: null means no limit', () => {
    const e = decide(input({ planLimits: { maxBatchSize: 10, monthlyVouchers: null } }));
    expect(limitOf(e, 'maxBatchSize')).toBe(10);
    expect(limitOf(e, 'monthlyVouchers')).toBeNull();
    expect(limitOf(e, 'missing')).toBeNull();
  });

  it('isLive', () => {
    expect(isLive({ status: 'ACTIVE', endsAt: null }, NOW)).toBe(true);
    expect(isLive({ status: 'ACTIVE', endsAt: NOW }, NOW)).toBe(false);
  });

  it('usage month is Sri Lanka time', () => {
    expect(usagePeriod(new Date('2026-12-31T19:00:00Z'))).toBe('2027-01');
    expect(usagePeriod(new Date('2026-12-31T18:00:00Z'))).toBe('2026-12');
  });
});
