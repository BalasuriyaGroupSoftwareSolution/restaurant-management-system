import { BillingPeriod, SubscriptionStatus } from '@dineflow/shared-types';

/**
 * The subscription rules as plain functions, so they can be unit tested
 * without a database. The services apply what these return.
 *
 * Rules (from the Stage 13 guide):
 *  - Never stop a till mid-service: suspension only blocks the website and uploads.
 *    Tills keep selling offline and upload everything once reactivated.
 *  - Never delete data on non-payment.
 *  - Limits block new things, not old ones.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * DAY_MS);
}

/** Adds whole billing periods. Month ends are clamped (31 Jan + 1 month = 28/29 Feb), in UTC. */
export function addPeriods(from: Date, period: BillingPeriod, count: number): Date {
  const months = period === BillingPeriod.YEARLY ? 12 * count : count;
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1, from.getUTCHours(), from.getUTCMinutes(), from.getUTCSeconds(), from.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return target;
}

export interface SubscriptionDates {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
}

export interface Transition {
  to: SubscriptionStatus;
  graceEndsAt: Date | null;
  reason: string;
}

/**
 * What the daily check should do to one subscription now, or null for nothing.
 * TRIAL or ACTIVE past its end date -> PAST_DUE (grace starts at that end date).
 * PAST_DUE past its grace end -> SUSPENDED.
 * SUSPENDED and CANCELLED are only changed by a person.
 */
export function dailyTransition(sub: SubscriptionDates, now: Date, graceDays: number): Transition | null {
  if (sub.status === SubscriptionStatus.TRIAL && sub.trialEndsAt && sub.trialEndsAt <= now) {
    return { to: SubscriptionStatus.PAST_DUE, graceEndsAt: addDays(sub.trialEndsAt, graceDays), reason: 'Trial ended without a payment' };
  }
  if (sub.status === SubscriptionStatus.ACTIVE && sub.currentPeriodEnd && sub.currentPeriodEnd <= now) {
    return { to: SubscriptionStatus.PAST_DUE, graceEndsAt: addDays(sub.currentPeriodEnd, graceDays), reason: 'Paid period ended without a payment' };
  }
  if (sub.status === SubscriptionStatus.PAST_DUE && sub.graceEndsAt && sub.graceEndsAt <= now) {
    return { to: SubscriptionStatus.SUSPENDED, graceEndsAt: sub.graceEndsAt, reason: 'Grace period ended without a payment' };
  }
  return null;
}

/**
 * Where a reactivated subscription goes: back to TRIAL or ACTIVE if its dates
 * still allow it, otherwise PAST_DUE with a fresh grace period, so the owner
 * has time to pay before the daily check suspends it again.
 */
export function reactivationTarget(sub: SubscriptionDates, now: Date, graceDays: number): Omit<Transition, 'reason'> {
  if (sub.currentPeriodEnd && sub.currentPeriodEnd > now) {
    return { to: SubscriptionStatus.ACTIVE, graceEndsAt: null };
  }
  if (!sub.currentPeriodEnd && sub.trialEndsAt && sub.trialEndsAt > now) {
    return { to: SubscriptionStatus.TRIAL, graceEndsAt: null };
  }
  return { to: SubscriptionStatus.PAST_DUE, graceEndsAt: addDays(now, graceDays) };
}

/**
 * The period a payment of `periods` billing periods covers.
 * It continues from the end of the last paid period (so a late payer does not
 * get the grace days free), or from the end of the trial if paying during it,
 * or from now for a new or cancelled subscription.
 */
export function paidPeriod(
  sub: SubscriptionDates,
  period: BillingPeriod,
  periods: number,
  now: Date,
): { start: Date; end: Date } {
  let start: Date;
  if (sub.status === SubscriptionStatus.CANCELLED) {
    start = now;
  } else if (sub.currentPeriodEnd) {
    start = sub.currentPeriodEnd;
  } else if (sub.trialEndsAt && sub.trialEndsAt > now) {
    start = sub.trialEndsAt;
  } else {
    start = now;
  }
  return { start, end: addPeriods(start, period, periods) };
}

/** The status after a payment that paid up to `periodEnd`. */
export function statusAfterPayment(periodEnd: Date, now: Date, graceDays: number): Omit<Transition, 'reason'> {
  return periodEnd > now
    ? { to: SubscriptionStatus.ACTIVE, graceEndsAt: null }
    : { to: SubscriptionStatus.PAST_DUE, graceEndsAt: addDays(now, graceDays) };
}

/** Is a "payment due soon" email due? Sent once per end date, `reminderDays` before it. */
export function reminderDue(
  sub: SubscriptionDates & { reminderSentFor: Date | null },
  now: Date,
  reminderDays: number,
): Date | null {
  const end =
    sub.status === SubscriptionStatus.ACTIVE ? sub.currentPeriodEnd : sub.status === SubscriptionStatus.TRIAL ? sub.trialEndsAt : null;
  if (!end || end <= now || reminderDays <= 0) return null;
  if (end.getTime() - now.getTime() > reminderDays * DAY_MS) return null;
  if (sub.reminderSentFor && sub.reminderSentFor.getTime() === end.getTime()) return null;
  return end;
}

/** The tenant status a subscription status gives. Existing code only knows ACTIVE and SUSPENDED. */
export function tenantBlocked(status: SubscriptionStatus): boolean {
  return status === SubscriptionStatus.SUSPENDED || status === SubscriptionStatus.CANCELLED;
}
