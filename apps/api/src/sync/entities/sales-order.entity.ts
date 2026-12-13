import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { PosOrder } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/** Whether the cloud's own tax calculation agrees with the till's. */
export const TaxCheck = {
  Ok: 'OK',
  /** The till's totals differ from the cloud's. The sale is kept; a manager must look at it. */
  Mismatch: 'MISMATCH',
  /** The till used a tax pack version the cloud does not run, so it could not be checked. */
  NotChecked: 'NOT_CHECKED',
} as const;
export type TaxCheck = (typeof TaxCheck)[keyof typeof TaxCheck];

/**
 * The cloud's copy of an order taken on a till. The till sends the whole order
 * with each change; the copy with the highest version wins, so events that
 * arrive late or out of order never undo a newer change.
 *
 * This is a sales record, not a tax document. VAT tax invoices are issued from
 * it later, in the cloud (Stage 10).
 */
@Entity('sales_order')
@Index('UQ_SALES_ORDER_POS_ID', ['tenantId', 'posOrderId'], { unique: true })
@Index('IDX_SALES_ORDER_BRANCH_DATE', ['tenantId', 'branchId', 'businessDate'])
@Index('IDX_SALES_ORDER_RECEIPT', ['tenantId', 'branchId', 'receiptNo'])
@Index('IDX_SALES_ORDER_CUSTOMER', ['tenantId', 'customerId'])
export class SalesOrderEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  /** The id the till gave the order (UUIDv7). */
  @Column({ type: 'varchar', length: 36 })
  posOrderId!: string;

  @Column({ type: 'varchar', length: 32 })
  receiptNo!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @Column({ type: 'varchar', length: 16 })
  channel!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  tableLabel!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  customerName!: string | null;

  /** The saved customer, found from the till's customer id or phone. null = walk-in. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  @ManyToOne(() => CustomerEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_SALES_ORDER_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  netMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  taxMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  totalMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  discountMinor!: number;

  @Column({ type: 'varchar', length: 32 })
  packVersion!: string;

  /** Whether the cloud's promotion calculation agrees with the till's (NONE when there were no promotions). */
  @Column({ type: 'varchar', length: 16, default: 'NONE' })
  promoCheck!: string;

  /** When the check did not agree: the discount the till gave and the one the cloud worked out. */
  @Column({ type: 'jsonb', nullable: true })
  promoCheckDetail!: { tillDiscountMinor: number; cloudDiscountMinor?: number; differences?: { promotion: string; till: number; cloud: number }[]; unknownVersions?: string[] } | null;

  /** The restaurant's trading day in its own time zone (YYYY-MM-DD). */
  @Column({ type: 'date' })
  businessDate!: string;

  @Column({ type: 'timestamptz' })
  openedAt!: Date;

  /** When the order was fully paid on the till (Stage 8). */
  @Column({ type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  /** Goes up by 1 with every change on the till. */
  @Column({ type: 'int' })
  version!: number;

  /** The whole order as the till sent it, lines included. */
  @Column({ type: 'jsonb' })
  snapshot!: PosOrder;

  @Column({ type: 'varchar', length: 16 })
  taxCheck!: TaxCheck;

  /** The cloud's own totals when they differ from the till's. */
  @Column({ type: 'jsonb', nullable: true })
  taxCheckDetail!: { netMinor: number; taxMinor: number; totalMinor: number } | null;
}
