import { Column, Entity, Index } from 'typeorm';
import { SubscriptionPaymentStatus, type SubscriptionPaymentMethod } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * A payment a restaurant made to Balasuriya Group for its subscription.
 *
 * This is Balasuriya Group's own income, not a restaurant sale. Balasuriya
 * Group's invoice (and VAT invoice, if it is VAT registered) is issued from
 * its own accounting system; vendorInvoiceNo records that number here. It
 * never goes through the restaurants' tax engine or RAMIS code.
 */
@Entity('subscription_payment')
@Index('UQ_SUBSCRIPTION_PAYHERE_PAYMENT', ['reference'], {
  unique: true,
  where: `"method" = 'PAYHERE' AND "reference" IS NOT NULL`,
})
export class SubscriptionPaymentEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  subscriptionId!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'char', length: 3 })
  currencyCode!: string;

  @Column({ type: 'date' })
  paidOn!: string;

  @Column({ type: 'varchar', length: 16 })
  method!: SubscriptionPaymentMethod;

  @Column({ type: 'varchar', length: 80, nullable: true })
  providerSubscriptionId!: string | null;

  @Column({ type: 'varchar', length: 16, default: SubscriptionPaymentStatus.RECEIVED })
  status!: SubscriptionPaymentStatus;

  /** Bank reference or cheque number. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  reference!: string | null;

  /** Balasuriya Group's own invoice number for this payment, from its accounting system. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  vendorInvoiceNo!: string | null;

  /** The paid period this payment covers. */
  @Column({ type: 'timestamptz' })
  periodStart!: Date;

  @Column({ type: 'timestamptz' })
  periodEnd!: Date;

  /** Optional link to the subscription_invoice settled by this payment. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  invoiceId!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  recordedBy!: string;

  @Column({ type: 'varchar', length: 400, nullable: true })
  note!: string | null;
}
