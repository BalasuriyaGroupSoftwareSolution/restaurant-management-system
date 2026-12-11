import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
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
export class CustomerRecommendationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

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

  @Column({ type: 'varchar', length: 40, nullable: true })
  decidedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  decisionNote!: string | null;
}
