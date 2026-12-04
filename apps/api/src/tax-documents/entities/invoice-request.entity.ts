import { Column, Entity, Index } from 'typeorm';
import type { InvoiceRequestStatus } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * A customer asked for a tax invoice (or an invoice with their name). From a
 * till it arrives with the order; it is saved in the same transaction as the
 * order, so it cannot be lost, and issued as soon as the order is paid.
 */
@Entity('invoice_request')
@Index('UQ_INVOICE_REQUEST_TILL', ['tenantId', 'salesOrderId'], { unique: true, where: `"source" = 'TILL'` })
@Index('IDX_INVOICE_REQUEST_OPEN', ['tenantId', 'branchId', 'status'])
export class InvoiceRequestEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  salesOrderId!: string;

  @Column({ type: 'varchar', length: 32 })
  receiptNo!: string;

  /** TILL (taken at payment) or DASHBOARD (customer came back later). */
  @Column({ type: 'varchar', length: 10 })
  source!: 'TILL' | 'DASHBOARD';

  @Column({ type: 'varchar', length: 20 })
  kind!: 'TAX_INVOICE' | 'COMMERCIAL_INVOICE';

  @Column({ type: 'varchar', length: 20, nullable: true })
  buyerTin!: string | null;

  @Column({ type: 'varchar', length: 200 })
  buyerName!: string;

  @Column({ type: 'varchar', length: 400 })
  buyerAddress!: string;

  /** Staff member (till) or user (dashboard) who took the request. */
  @Column({ type: 'varchar', length: 36 })
  requestedBy!: string;

  /** When the customer asked: the till's clock for till requests. */
  @Column({ type: 'timestamptz' })
  requestedAt!: Date;

  @Column({ type: 'varchar', length: 12 })
  status!: InvoiceRequestStatus;

  /** Why it is blocked, in words for the dashboard. */
  @Column({ type: 'varchar', length: 400, nullable: true })
  problem!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  documentId!: string | null;
}
