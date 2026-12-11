import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import { PromotionEntity } from './promotion.entity.js';

export const RedemptionStatus = {
  /** Counted: the cloud's own calculation agrees. */
  Valid: 'VALID',
  /** Kept, but not counted: the cloud worked out something different, or a limit was passed offline. */
  Flagged: 'FLAGGED',
  /** The order was refunded or voided, so the benefit was given back. */
  Reversed: 'REVERSED',
} as const;
export type RedemptionStatus = (typeof RedemptionStatus)[keyof typeof RedemptionStatus];

/**
 * One promotion used on one order. Written by the cloud from the synced
 * order, so a redemption can never be counted twice: there is one row per
 * order and promotion, updated when a newer copy of the order arrives.
 */
@Entity('promotion_redemption')
@Index('UQ_PROMOTION_REDEMPTION_ORDER', ['salesOrderId', 'promotionId'], { unique: true })
@Index('IDX_PROMOTION_REDEMPTION_PROMOTION', ['tenantId', 'promotionId'])
@Index('IDX_PROMOTION_REDEMPTION_CUSTOMER', ['tenantId', 'customerId'])
@Index('IDX_PROMOTION_REDEMPTION_DATE', ['tenantId', 'businessDate'])
export class PromotionRedemptionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  promotionId!: string;

  @ManyToOne(() => PromotionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'promotionId' })
  promotion?: PromotionEntity;

  @Column({ type: 'int' })
  promotionVersion!: number;

  @Column({ type: 'varchar', length: ID_LENGTH })
  salesOrderId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  @Column({ type: 'date' })
  businessDate!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  discountMinor!: number;

  @Column({ type: 'int', default: 0 })
  freeUnits!: number;

  @Column({ type: 'varchar', length: 32, nullable: true })
  couponCode!: string | null;

  @Column({ type: 'varchar', length: 12, default: 'VALID' })
  status!: RedemptionStatus;

  /** Why it was flagged, in plain words. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;
}
