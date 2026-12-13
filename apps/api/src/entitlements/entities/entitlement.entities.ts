import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, Unique, UpdateDateColumn } from 'typeorm';
import type { FeatureLimits, FeatureRequestStatus, TenantFeatureSource, TenantFeatureStatus } from '@dineflow/shared-types';
import { BaseEntity, ID_LENGTH } from '../../base.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { PlanEntity } from '../../platform/entities/plan.entity.js';

export const FEATURE_KEY_LENGTH = 60;

/** A feature Balasuriya Group can sell or put in a plan, e.g. voucher.bulk_generation. Platform-wide. */
@Entity('feature')
@Check('CHK_FEATURE_KEY', `"key" ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'`)
export class FeatureEntity {
  @PrimaryColumn({ type: 'varchar', length: FEATURE_KEY_LENGTH, primaryKeyConstraintName: 'PK_FEATURE' })
  key!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  description!: string;

  /** Groups features on the Add-ons page, e.g. Vouchers. */
  @Column({ type: 'varchar', length: 40, default: 'General' })
  category!: string;

  /** Restaurants may ask for it as an add-on. */
  @Column({ type: 'boolean', default: false })
  addonAvailable!: boolean;

  /** Add-on price a month, minor units. Null: price on request. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  addonMonthlyMinor!: number | null;

  /** Free trial days offered with the add-on. 0: no trial. */
  @Column({ type: 'int', default: 0 })
  trialDays!: number;

  /** Limits this feature understands, e.g. ["maxBatchSize","monthlyVouchers"]. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  limitKeys!: string[];

  /** Retired features are off for everyone. */
  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}

/** A feature included in a plan, with the plan's limits for it. */
@Entity('plan_feature')
@Unique('UQ_PLAN_FEATURE', ['planId', 'featureKey'])
export class PlanFeatureEntity extends BaseEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  planId!: string;

  @ManyToOne(() => PlanEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'planId', foreignKeyConstraintName: 'FK_PLAN_FEATURE_PLAN' })
  plan?: PlanEntity;

  @Column({ type: 'varchar', length: FEATURE_KEY_LENGTH })
  featureKey!: string;

  @ManyToOne(() => FeatureEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'featureKey', referencedColumnName: 'key', foreignKeyConstraintName: 'FK_PLAN_FEATURE_FEATURE' })
  feature?: FeatureEntity;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  limits!: FeatureLimits;
}

/** A restaurant's own add-on, trial or grant for one feature, and its state. */
@Entity('tenant_feature')
@Unique('UQ_TENANT_FEATURE', ['tenantId', 'featureKey'])
@Check('CHK_TENANT_FEATURE_STATUS', `"status" IN ('REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ACTIVE', 'SUSPENDED', 'CANCELLED', 'EXPIRED')`)
@Check('CHK_TENANT_FEATURE_SOURCE', `"source" IN ('ADDON', 'TRIAL', 'GRANT')`)
export class TenantFeatureEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: FEATURE_KEY_LENGTH })
  featureKey!: string;

  @ManyToOne(() => FeatureEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'featureKey', referencedColumnName: 'key', foreignKeyConstraintName: 'FK_TENANT_FEATURE_FEATURE' })
  feature?: FeatureEntity;

  @Column({ type: 'varchar', length: 20 })
  status!: TenantFeatureStatus;

  @Column({ type: 'varchar', length: 10, default: 'ADDON' })
  source!: TenantFeatureSource;

  /** When it was switched on. */
  @Column({ type: 'timestamptz', nullable: true })
  startsAt!: Date | null;

  /** It stops after this (end of a trial or fixed period). Null: until changed. */
  @Column({ type: 'timestamptz', nullable: true })
  endsAt!: Date | null;

  /** Agreed price a month, minor units. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  priceMinor!: number | null;

  /** Overrides the plan's limits for this restaurant. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  limits!: FeatureLimits;

  @Column({ type: 'varchar', length: 400, nullable: true })
  note!: string | null;
}

/** An owner's request for an add-on. A request is not an activation. */
@Entity('feature_request')
@Index('IDX_FEATURE_REQUEST_STATUS', ['status', 'createdAt'])
@Check('CHK_FEATURE_REQUEST_STATUS', `"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`)
export class FeatureRequestEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: FEATURE_KEY_LENGTH })
  featureKey!: string;

  @ManyToOne(() => FeatureEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'featureKey', referencedColumnName: 'key', foreignKeyConstraintName: 'FK_FEATURE_REQUEST_FEATURE' })
  feature?: FeatureEntity;

  @Column({ type: 'varchar', length: 12, default: 'PENDING' })
  status!: FeatureRequestStatus;

  /** userId of the owner or admin who asked. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  requestedBy!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  /** userId of the platform admin, or of the owner who cancelled. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  decidedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote!: string | null;
}

/** How much of a feature a restaurant used in a month, e.g. vouchers generated. */
@Entity('feature_usage')
@Unique('UQ_FEATURE_USAGE', ['tenantId', 'featureKey', 'metric', 'period'])
export class FeatureUsageEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: FEATURE_KEY_LENGTH })
  featureKey!: string;

  @Column({ type: 'varchar', length: 40 })
  metric!: string;

  /** YYYY-MM, Sri Lanka time. */
  @Column({ type: 'char', length: 7 })
  period!: string;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  amount!: number;
}

/** History of every entitlement change. Rows are never changed or deleted. */
@Entity('entitlement_event')
@Index('IDX_ENTITLEMENT_EVENT_TENANT', ['tenantId', 'createdAt'])
export class EntitlementEventEntity extends BaseEntity {
  /** Null for a plan-level change. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  tenantId!: string | null;

  @Column({ type: 'varchar', length: FEATURE_KEY_LENGTH, nullable: true })
  featureKey!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  planId!: string | null;

  /** e.g. addon.requested, addon.activated, plan.features_changed. */
  @Column({ type: 'varchar', length: 40 })
  action!: string;

  /** userId; null = the system (expiry check). */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  actorUserId!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  detail!: Record<string, unknown>;
}

export const ENTITLEMENT_ENTITIES = [FeatureEntity, PlanFeatureEntity, TenantFeatureEntity, FeatureRequestEntity, FeatureUsageEntity, EntitlementEventEntity];
