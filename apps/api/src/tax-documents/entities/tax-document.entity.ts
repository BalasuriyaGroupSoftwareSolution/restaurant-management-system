import { Column, Entity, Index } from 'typeorm';
import type { TaxDocumentKind, TaxDocumentLine, TaxDocumentParty } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * A document issued by the cloud from a sale: VAT tax invoice, credit note or
 * commercial invoice (Stage 10).
 *
 * Never changed or deleted after it is issued: a database trigger (see the
 * AddTaxDocuments migration) refuses UPDATE and DELETE. A mistake is
 * corrected with a credit note. Supplier and buyer details are copied in, so
 * later edits to the tax profile never alter an issued document.
 */
@Entity('tax_document')
@Index('UQ_TAX_DOCUMENT_NUMBER', ['tenantId', 'documentNumber'], { unique: true })
@Index('UQ_TAX_DOCUMENT_SERIES_SEQ', ['tenantId', 'type', 'seriesCode', 'seq'], { unique: true })
@Index('UQ_TAX_DOCUMENT_ONE_CREDIT', ['tenantId', 'relatesToId'], { unique: true, where: `"type" = 'CREDIT_NOTE'` })
@Index('IDX_TAX_DOCUMENT_BRANCH_DATE', ['tenantId', 'branchId', 'issueDate'])
@Index('IDX_TAX_DOCUMENT_ORDER', ['tenantId', 'salesOrderId'])
export class TaxDocumentEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: TaxDocumentKind;

  @Column({ type: 'varchar', length: 40 })
  documentNumber!: string;

  @Column({ type: 'varchar', length: 15 })
  seriesCode!: string;

  @Column({ type: 'int' })
  seq!: number;

  @Column({ type: 'varchar', length: ID_LENGTH })
  salesOrderId!: string;

  @Column({ type: 'varchar', length: 32 })
  receiptNo!: string;

  /** For a credit note: the invoice it corrects. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  relatesToId!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  relatesToNumber!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason!: string | null;

  /** Date of the document, in the branch's time zone. */
  @Column({ type: 'date' })
  issueDate!: string;

  /** Date the food was supplied (the sale was paid), in the branch's time zone. */
  @Column({ type: 'date' })
  supplyDate!: string;

  @Column({ type: 'timestamptz' })
  issuedAt!: Date;

  /** User id, or SYSTEM when issued automatically after a till synced. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  issuedBy!: string;

  @Column({ type: 'jsonb' })
  supplier!: TaxDocumentParty;

  @Column({ type: 'jsonb' })
  buyer!: TaxDocumentParty;

  @Column({ type: 'jsonb' })
  lines!: TaxDocumentLine[];

  @Column({ type: 'jsonb' })
  otherLines!: TaxDocumentLine[];

  @Column({ type: 'jsonb' })
  breakdown!: { rateBasisPoints: number | null; netMinor: number; taxMinor: number }[];

  @Column({ type: 'bigint', transformer: moneyTransformer })
  netMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  taxMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  totalMinor!: number;

  @Column({ type: 'varchar', length: 3 })
  currencyCode!: string;

  @Column({ type: 'varchar', length: 32 })
  packVersion!: string;
}
