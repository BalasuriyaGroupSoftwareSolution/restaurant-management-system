import { Column, Entity, Index } from 'typeorm';
import type { BillingPeriod, SubscriptionInvoiceStatus } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * A subscription invoice issued by Balasuriya Group to a customer restaurant.
 *
 * Separate from the restaurant's own sales and IRD tax documents: this is
 * Balasuriya Group's B2B billing record to its tenant.
 */
@Entity('subscription_invoice')
@Index('UQ_SUBSCRIPTION_INVOICE_NO', ['invoiceNo'], { unique: true })
export class SubscriptionInvoiceEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  subscriptionId!: string;

  /** DineFlow subscription invoice reference, e.g. BG-2026-0001. */
  @Column({ type: 'varchar', length: 40 })
  invoiceNo!: string;

  /** Optional invoice number from Balasuriya Group's external accounting system. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  vendorInvoiceNo!: string | null;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'char', length: 3 })
  currencyCode!: string;

  @Column({ type: 'int', default: 1 })
  periods!: number;

  @Column({ type: 'varchar', length: 8 })
  billingPeriod!: BillingPeriod;

  @Column({ type: 'timestamptz' })
  periodStart!: Date;

  @Column({ type: 'timestamptz' })
  periodEnd!: Date;

  @Column({ type: 'date' })
  dueDate!: string;

  @Column({ type: 'timestamptz' })
  issuedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ type: 'varchar', length: 12 })
  status!: SubscriptionInvoiceStatus;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  paymentId!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  issuedBy!: string | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  note!: string | null;
}
