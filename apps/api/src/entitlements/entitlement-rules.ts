import { SubscriptionStatus, TenantFeatureSource, TenantFeatureStatus, type FeatureEntitlement, type FeatureLimits } from '@dineflow/shared-types';

/** Subscription states in which paid features work (the same ones in which the back office works). */
export const USABLE_SUBSCRIPTION: readonly string[] = [SubscriptionStatus.TRIAL, SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE];

export interface RuleInput {
  key: string;
  feature: { active: boolean } | null;
  /** null: the restaurant has no subscription at all (old data): no limits, like PlanLimitsService. */
  subscriptionStatus: string | null;
  planLimits: FeatureLimits | null;
  tenantFeature: { status: string; source: string; endsAt: Date | null; limits: FeatureLimits } | null;
  now: Date;
}

/**
 * Whether a restaurant may use a feature. No database, so it is easy to test.
 *
 * 1. Unknown or retired feature: no.
 * 2. Suspended by Balasuriya Group (tenant_feature SUSPENDED): no, even if the plan has it.
 * 3. No subscription at all: yes (old restaurants keep working).
 * 4. Subscription not usable (SUSPENDED, CANCELLED): no.
 * 5. An ACTIVE add-on, trial or grant whose end has not passed: yes, its limits over the plan's.
 * 6. In the plan: yes, with the plan's limits.
 */
export function decide(input: RuleInput): FeatureEntitlement {
  const base = { key: input.key, limits: {}, endsAt: null } as const;
  if (!input.feature) return { ...base, allowed: false, source: null, reason: 'UNKNOWN_FEATURE' };
  if (!input.feature.active) return { ...base, allowed: false, source: null, reason: 'FEATURE_RETIRED' };
  const tf = input.tenantFeature;
  if (tf?.status === TenantFeatureStatus.SUSPENDED) return { ...base, allowed: false, source: null, reason: 'SUSPENDED' };
  if (input.subscriptionStatus === null) return { ...base, allowed: true, source: 'NO_SUBSCRIPTION', reason: null };
  if (!USABLE_SUBSCRIPTION.includes(input.subscriptionStatus)) return { ...base, allowed: false, source: null, reason: 'SUBSCRIPTION_INACTIVE' };
  if (tf && isLive(tf, input.now)) {
    const source = tf.source === TenantFeatureSource.TRIAL ? 'TRIAL' : tf.source === TenantFeatureSource.GRANT ? 'GRANT' : 'ADDON';
    return { key: input.key, allowed: true, source, reason: null, limits: { ...(input.planLimits ?? {}), ...tf.limits }, endsAt: tf.endsAt ? tf.endsAt.toISOString() : null };
  }
  if (input.planLimits) return { ...base, allowed: true, source: 'PLAN', reason: null, limits: { ...input.planLimits } };
  return { ...base, allowed: false, source: null, reason: 'NOT_IN_PLAN' };
}

/** An add-on row that switches the feature on right now. */
export function isLive(tf: { status: string; endsAt: Date | null }, now: Date): boolean {
  return tf.status === TenantFeatureStatus.ACTIVE && (tf.endsAt === null || tf.endsAt.getTime() > now.getTime());
}

/** A limit, or null for no limit. */
export function limitOf(e: FeatureEntitlement, name: string): number | null {
  const v = e.limits[name];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** YYYY-MM in Sri Lanka time (UTC+5:30), for monthly usage. */
export function usagePeriod(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 7);
}

/**
 * Which status changes a person may make. The system also moves ACTIVE to
 * EXPIRED when the end date passes.
 */
export const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  REQUESTED: ['PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'REJECTED', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'ACTIVE', 'REJECTED', 'CANCELLED'],
  APPROVED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['SUSPENDED', 'CANCELLED', 'EXPIRED'],
  SUSPENDED: ['ACTIVE', 'CANCELLED'],
  REJECTED: ['REQUESTED', 'ACTIVE'],
  CANCELLED: ['REQUESTED', 'ACTIVE'],
  EXPIRED: ['REQUESTED', 'ACTIVE'],
};
