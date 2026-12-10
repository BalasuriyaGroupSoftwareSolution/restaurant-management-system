import type { EntityManager } from 'typeorm';
import { SubscriptionEventType, SubscriptionStatus, TenantStatus, BillingPeriod } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { PlanEntity } from './entities/plan.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionEventEntity } from './entities/subscription-event.entity.js';
import { addDays, tenantBlocked } from './lifecycle.js';

/**
 * The only code that writes subscriptions. Every function takes the caller's
 * EntityManager so the change, its log line and the tenant status are saved
 * in one transaction.
 */

export interface Actor {
  /** null = the daily status check (the system). */
  userId: string | null;
  reason: string;
}

export async function logEvent(
  manager: EntityManager,
  sub: Pick<SubscriptionEntity, 'tenantId'>,
  type: SubscriptionEventType,
  actor: Actor,
  extra: { fromStatus?: SubscriptionStatus | null; toStatus?: SubscriptionStatus | null; data?: Record<string, unknown> } = {},
): Promise<SubscriptionEventEntity> {
  const event = manager.create(SubscriptionEventEntity, {
    tenantId: sub.tenantId,
    type,
    fromStatus: extra.fromStatus ?? null,
    toStatus: extra.toStatus ?? null,
    actorUserId: actor.userId,
    reason: actor.reason.slice(0, 400),
    data: extra.data ?? {},
  });
  return manager.save(event);
}

/** Keeps the existing tenant.status (checked by the website guard and the tills) in step with the subscription. */
export async function syncTenantStatus(manager: EntityManager, tenantId: string, status: SubscriptionStatus): Promise<void> {
  await manager.update(TenantEntity, { id: tenantId }, { status: tenantBlocked(status) ? TenantStatus.SUSPENDED : TenantStatus.ACTIVE });
}

/** Changes the status, logs it and updates the tenant. Does nothing if the status is already `to`. */
export async function applyStatus(
  manager: EntityManager,
  sub: SubscriptionEntity,
  to: SubscriptionStatus,
  graceEndsAt: Date | null,
  actor: Actor,
  data: Record<string, unknown> = {},
): Promise<boolean> {
  const from = sub.status;
  sub.graceEndsAt = to === SubscriptionStatus.PAST_DUE || to === SubscriptionStatus.SUSPENDED ? graceEndsAt : null;
  if (to === SubscriptionStatus.CANCELLED) sub.cancelledAt = new Date();
  else if (from === SubscriptionStatus.CANCELLED) sub.cancelledAt = null;
  if (from === to) {
    await manager.save(sub);
    return false;
  }
  sub.status = to;
  await manager.save(sub);
  await logEvent(manager, sub, SubscriptionEventType.STATUS_CHANGED, actor, { fromStatus: from, toStatus: to, data });
  await syncTenantStatus(manager, sub.tenantId, to);
  return true;
}

/** Starts a trial on `plan` for a new restaurant. */
export async function startTrial(
  manager: EntityManager,
  tenantId: string,
  plan: PlanEntity,
  trialDays: number,
  actor: Actor,
  now = new Date(),
): Promise<SubscriptionEntity> {
  const sub = manager.create(SubscriptionEntity, {
    tenantId,
    planId: plan.id,
    status: SubscriptionStatus.TRIAL,
    billingPeriod: BillingPeriod.MONTHLY,
    trialEndsAt: addDays(now, trialDays),
    currentPeriodEnd: null,
    graceEndsAt: null,
    reminderSentFor: null,
    cancelledAt: null,
  });
  await manager.save(sub);
  await logEvent(manager, sub, SubscriptionEventType.STARTED, actor, {
    toStatus: SubscriptionStatus.TRIAL,
    data: { plan: plan.code, trialDays, trialEndsAt: sub.trialEndsAt?.toISOString() },
  });
  await syncTenantStatus(manager, tenantId, SubscriptionStatus.TRIAL);
  return sub;
}
