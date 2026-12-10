import { Column, Entity, Index } from 'typeorm';
import type { SubscriptionEventType, SubscriptionStatus } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/** The subscription log: every change, with who, when and why. Rows are never changed or deleted. */
@Entity('subscription_event')
@Index('IDX_SUBSCRIPTION_EVENT_TENANT_TIME', ['tenantId', 'createdAt'])
export class SubscriptionEventEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 24 })
  type!: SubscriptionEventType;

  @Column({ type: 'varchar', length: 16, nullable: true })
  fromStatus!: SubscriptionStatus | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  toStatus!: SubscriptionStatus | null;

  /** userId of the platform admin or owner; null = the daily status check. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  actorUserId!: string | null;

  @Column({ type: 'varchar', length: 400 })
  reason!: string;

  /** Extra facts, e.g. { fromPlan, toPlan } or { paymentId }. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  data!: Record<string, unknown>;
}
