import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

export const CouponStatus = { Active: 'ACTIVE', Void: 'VOID' } as const;
export type CouponStatus = (typeof CouponStatus)[keyof typeof CouponStatus];

/**
 * One issued coupon code for a promotion with unique codes. Its uses are the
 * VALID promotion_redemption rows with this code, so a refund gives a use back.
 */
@Entity('coupon')
@Index('UQ_COUPON_CODE', ['tenantId', 'code'], { unique: true })
export class CouponEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  promotionId!: string;

  /** Capital letters, digits and -. */
  @Column({ type: 'varchar', length: 32 })
  code!: string;

  /** Only this customer may use it. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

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
