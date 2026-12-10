import { BillingPeriod, SubscriptionStatus } from '@dineflow/shared-types';
import { addPeriods, dailyTransition, paidPeriod, reactivationTarget, reminderDue, statusAfterPayment, tenantBlocked, type SubscriptionDates } from './lifecycle.js';

const at = (s: string) => new Date(s);
const sub = (over: Partial<SubscriptionDates> = {}): SubscriptionDates => ({
  status: SubscriptionStatus.ACTIVE,
  trialEndsAt: null,
  currentPeriodEnd: null,
  graceEndsAt: null,
  ...over,
});
const NOW = at('2026-12-10T00:00:00Z');

describe('Stage 13 subscription rules', () => {
  it('adds months and years, clamping month ends', () => {
    expect(addPeriods(at('2026-01-31T10:00:00Z'), BillingPeriod.MONTHLY, 1).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(addPeriods(at('2028-01-31T10:00:00Z'), BillingPeriod.MONTHLY, 1).toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addPeriods(at('2026-12-10T00:00:00Z'), BillingPeriod.MONTHLY, 3).toISOString()).toBe('2027-03-10T00:00:00.000Z');
    expect(addPeriods(at('2026-12-10T00:00:00Z'), BillingPeriod.YEARLY, 1).toISOString()).toBe('2027-12-10T00:00:00.000Z');
  });

  it('moves an ended trial to PAST_DUE with grace counted from the trial end', () => {
    const t = dailyTransition(sub({ status: SubscriptionStatus.TRIAL, trialEndsAt: at('2026-12-09T00:00:00Z') }), NOW, 7);
    expect(t).toMatchObject({ to: SubscriptionStatus.PAST_DUE });
    expect(t?.graceEndsAt?.toISOString()).toBe('2026-12-16T00:00:00.000Z');
  });

  it('moves an ended paid period to PAST_DUE, and leaves a running one alone', () => {
    expect(dailyTransition(sub({ currentPeriodEnd: at('2026-12-10T00:00:00Z') }), NOW, 7)?.to).toBe(SubscriptionStatus.PAST_DUE);
    expect(dailyTransition(sub({ currentPeriodEnd: at('2026-12-11T00:00:00Z') }), NOW, 7)).toBeNull();
  });

  it('suspends only after the grace period', () => {
    expect(dailyTransition(sub({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: at('2026-12-11T00:00:00Z') }), NOW, 7)).toBeNull();
    expect(dailyTransition(sub({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: at('2026-12-10T00:00:00Z') }), NOW, 7)?.to).toBe(SubscriptionStatus.SUSPENDED);
  });

  it('never changes SUSPENDED or CANCELLED by itself', () => {
    for (const status of [SubscriptionStatus.SUSPENDED, SubscriptionStatus.CANCELLED]) {
      expect(dailyTransition(sub({ status, currentPeriodEnd: at('2020-01-01T00:00:00Z'), graceEndsAt: at('2020-01-01T00:00:00Z') }), NOW, 7)).toBeNull();
    }
  });

  it('reactivates to ACTIVE, TRIAL, or PAST_DUE with fresh grace, depending on the dates', () => {
    expect(reactivationTarget(sub({ status: SubscriptionStatus.SUSPENDED, currentPeriodEnd: at('2027-01-01T00:00:00Z') }), NOW, 7).to).toBe(SubscriptionStatus.ACTIVE);
    expect(reactivationTarget(sub({ status: SubscriptionStatus.SUSPENDED, trialEndsAt: at('2026-12-20T00:00:00Z') }), NOW, 7).to).toBe(SubscriptionStatus.TRIAL);
    const late = reactivationTarget(sub({ status: SubscriptionStatus.SUSPENDED, currentPeriodEnd: at('2026-11-01T00:00:00Z') }), NOW, 7);
    expect(late.to).toBe(SubscriptionStatus.PAST_DUE);
    expect(late.graceEndsAt?.toISOString()).toBe('2026-12-17T00:00:00.000Z');
  });

  it('continues a payment from the last paid end, the trial end, or now', () => {
    const late = paidPeriod(sub({ status: SubscriptionStatus.PAST_DUE, currentPeriodEnd: at('2026-12-01T00:00:00Z') }), BillingPeriod.MONTHLY, 1, NOW);
    expect([late.start.toISOString(), late.end.toISOString()]).toEqual(['2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z']);
    const inTrial = paidPeriod(sub({ status: SubscriptionStatus.TRIAL, trialEndsAt: at('2026-12-20T00:00:00Z') }), BillingPeriod.MONTHLY, 1, NOW);
    expect(inTrial.start.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    const back = paidPeriod(sub({ status: SubscriptionStatus.CANCELLED, currentPeriodEnd: at('2026-01-01T00:00:00Z') }), BillingPeriod.YEARLY, 1, NOW);
    expect(back.start).toEqual(NOW);
  });

  it('becomes ACTIVE after a payment that reaches the future, PAST_DUE otherwise', () => {
    expect(statusAfterPayment(at('2027-01-01T00:00:00Z'), NOW, 7).to).toBe(SubscriptionStatus.ACTIVE);
    expect(statusAfterPayment(at('2026-12-05T00:00:00Z'), NOW, 7).to).toBe(SubscriptionStatus.PAST_DUE);
  });

  it('sends one reminder per end date, a few days before it', () => {
    const s = { ...sub({ currentPeriodEnd: at('2026-12-12T00:00:00Z') }), reminderSentFor: null };
    expect(reminderDue(s, NOW, 3)?.toISOString()).toBe('2026-12-12T00:00:00.000Z');
    expect(reminderDue({ ...s, reminderSentFor: at('2026-12-12T00:00:00Z') }, NOW, 3)).toBeNull();
    expect(reminderDue({ ...s, currentPeriodEnd: at('2026-12-20T00:00:00Z') }, NOW, 3)).toBeNull();
  });

  it('blocks the tenant only when SUSPENDED or CANCELLED', () => {
    expect(Object.values(SubscriptionStatus).filter(tenantBlocked)).toEqual([SubscriptionStatus.SUSPENDED, SubscriptionStatus.CANCELLED]);
  });
});
