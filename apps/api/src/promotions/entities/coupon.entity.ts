import { Check, Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { PromotionEntity } from './promotion.entity.js';

export const CouponStatus = { Active: 'ACTIVE', Void: 'VOID' } as const;
export type CouponStatus = (typeof CouponStatus)[keyof typeof CouponStatus];

/**
 * One issued coupon code for a promotion with unique codes. Its uses are the
 * VALID promotion_redemption rows with this code, so a refund gives a use back.
 */
@Entity('coupon')
@Unique('UQ_COUPON_CODE', ['tenantId', 'code'])
@Index('IDX_COUPON_PROMOTION', ['tenantId', 'promotionId'])
@Index('IDX_COUPON_CUSTOMER', ['tenantId', 'customerId'])
@Check('CHK_COUPON_CODE', `"code" ~ '^[A-Z0-9-]{3,32}$'`)
@Check('CHK_COUPON_USES', `"maxUses" >= 1`)
@Check('CHK_COUPON_STATUS', `"status" IN ('ACTIVE', 'VOID')`)
export class CouponEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  promotionId!: string;

  @ManyToOne(() => PromotionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'promotionId', foreignKeyConstraintName: 'FK_COUPON_PROMOTION' })
  promotion?: PromotionEntity;

  /** Capital letters, digits and -. */
  @Column({ type: 'varchar', length: 32 })
  code!: string;

  /** Only this customer may use it. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  @ManyToOne(() => CustomerEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_COUPON_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'int', default: 1 })
  maxUses!: number;

  /** Last day it can be used. Null: until the promotion ends. */
  @Column({ type: 'date', nullable: true })
  expiresOn!: string | null;

  @Column({ type: 'varchar', length: 12, default: CouponStatus.Active })
  status!: CouponStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  createdBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;
}
