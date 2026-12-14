import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';

const milli = { to: (v: number) => v, from: (v: string | number) => Number(v) };

/** Someone the restaurant buys from (purchasing module). */
@Entity('supplier')
@Index('UQ_SUPPLIER_NAME', ['tenantId', 'name'], { unique: true, where: '"archivedAt" IS NULL' })
@Check('CHK_SUPPLIER_TERMS', `"paymentTermsDays" >= 0 AND "paymentTermsDays" <= 365`)
export class SupplierEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  contactName!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 254, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address!: string | null;

  /** The supplier's VAT or tax number, for the books. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  taxNumber!: string | null;

  @Column({ type: 'int', default: 30 })
  paymentTermsDays!: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

export type PurchaseOrderStatus = 'DRAFT' | 'SENT' | 'PARTLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

/** An order to a supplier for one branch. Lines are changed only while it is a draft. */
@Entity('purchase_order')
@Index('UQ_PURCHASE_ORDER_NUMBER', ['tenantId', 'number'], { unique: true })
@Index('IDX_PURCHASE_ORDER_BRANCH', ['tenantId', 'branchId', 'status'])
@Check('CHK_PURCHASE_ORDER_STATUS', `"status" IN ('DRAFT', 'SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CANCELLED')`)
export class PurchaseOrderEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  supplierId!: string;

  /** PO-00001, counting up per restaurant. */
  @Column({ type: 'varchar', length: 16 })
  number!: string;

  @Column({ type: 'varchar', length: 16, default: 'DRAFT' })
  status!: PurchaseOrderStatus;

  @Column({ type: 'date', nullable: true })
  expectedOn!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;
}

@Entity('purchase_order_line')
@Index('IDX_PURCHASE_ORDER_LINE_ORDER', ['tenantId', 'purchaseOrderId'])
@Check('CHK_PURCHASE_ORDER_LINE', `"quantityMilli" > 0 AND "receivedMilli" >= 0 AND "unitCostMinor" >= 0`)
export class PurchaseOrderLineEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  purchaseOrderId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'bigint', transformer: milli })
  quantityMilli!: number;

  /** Agreed price per stock unit. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  unitCostMinor!: number;

  @Column({ type: 'bigint', default: 0, transformer: milli })
  receivedMilli!: number;

  /** What the goods received on this line cost (at the prices actually charged). */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  receivedValueMinor!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}

/** Money paid to a supplier. Never edited: a mistake is reversed with a negative payment. */
@Entity('supplier_payment')
@Index('IDX_SUPPLIER_PAYMENT', ['tenantId', 'supplierId', 'paidOn'])
@Check('CHK_SUPPLIER_PAYMENT', `"amountMinor" <> 0 AND "method" IN ('CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER')`)
export class SupplierPaymentEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  supplierId!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'date' })
  paidOn!: string;

  @Column({ type: 'varchar', length: 8 })
  method!: 'CASH' | 'BANK' | 'CARD' | 'CHEQUE' | 'OTHER';

  @Column({ type: 'varchar', length: 80, nullable: true })
  reference!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  recordedBy!: string;
}

export const PURCHASING_ENTITIES = [SupplierEntity, PurchaseOrderEntity, PurchaseOrderLineEntity, SupplierPaymentEntity];
