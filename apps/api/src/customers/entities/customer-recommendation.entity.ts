import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { PromotionEntity } from '../../promotions/entities/promotion.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

export const RecommendationStatus = { Pending: 'PENDING', Approved: 'APPROVED', Rejected: 'REJECTED', Expired: 'EXPIRED' } as const;
export type RecommendationStatus = (typeof RecommendationStatus)[keyof typeof RecommendationStatus];

/**
 * A suggested offer for one customer, made by a plain rule with a written
 * reason. Nothing reaches a till until a manager approves it, which creates
 * a promotion for that customer (approved in the same step).
 */
@Entity('customer_recommendation')
@Index('IDX_CUSTOMER_RECOMMENDATION_TENANT_STATUS', ['tenantId', 'status'])
// Partial unique index (at most one pending recommendation of each kind per customer), kept as the migration made it.
@Index('UQ_CUSTOMER_RECOMMENDATION_PENDING', { synchronize: false })
@Check('CHK_CUSTOMER_RECOMMENDATION_STATUS', `"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')`)
export class CustomerRecommendationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @ManyToOne(() => CustomerEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_CUSTOMER_RECOMMENDATION_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'varchar', length: 24 })
  kind!: string;

  @Column({ type: 'varchar', length: 12, default: RecommendationStatus.Pending })
  status!: RecommendationStatus;

  @Column({ type: 'varchar', length: 300 })
  reason!: string;

  /** The promotion it would create (PromotionInput fields). */
  @Column({ type: 'jsonb' })
  proposal!: Record<string, unknown>;

  /** The figures behind it, for the manager. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  basis!: Record<string, unknown>;

  /** Discount the customer would get on their usual order. A cost, not a forecast of profit. */
  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  estimatedCostMinor!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  promotionId!: string | null;

  @ManyToOne(() => PromotionEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'promotionId', foreignKeyConstraintName: 'FK_CUSTOMER_RECOMMENDATION_PROMOTION' })
  promotion?: PromotionEntity;

  @Column({ type: 'varchar', length: 40, nullable: true })
  decidedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  decisionNote!: string | null;
}
