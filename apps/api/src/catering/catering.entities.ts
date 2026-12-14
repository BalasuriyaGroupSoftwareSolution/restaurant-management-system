import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

export const CATERING_STATUSES = ['QUOTE', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'COMPLETED', 'CANCELLED'] as const;
export type CateringStatus = (typeof CATERING_STATUSES)[number];
export interface CateringLine {
  description: string;
  quantity: number;
  unitPriceMinor: number;
}
export interface CateringPayment {
  at: string;
  amountMinor: number;
  method: 'CASH' | 'CARD' | 'BANK';
  reference: string | null;
  by: string | null;
}

/**
 * A catering job: a quote that becomes an order for an event. Lines can
 * change until it is confirmed; payments are only ever added.
 */
@Entity('catering_order')
@Index('UQ_CATERING_NUMBER', ['tenantId', 'number'], { unique: true })
@Index('IDX_CATERING_BRANCH_DATE', ['tenantId', 'branchId', 'eventDate'])
@Check('CHK_CATERING_STATUS', `"status" IN ('QUOTE', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'COMPLETED', 'CANCELLED')`)
@Check('CHK_CATERING_GUESTS', `"guests" > 0`)
export class CateringOrderEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 12 })
  number!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 120 })
  customerName!: string;

  @Column({ type: 'varchar', length: 30 })
  customerPhone!: string;

  @Column({ type: 'varchar', length: 254, nullable: true })
  customerEmail!: string | null;

  @Column({ type: 'date' })
  eventDate!: string;

  @Column({ type: 'varchar', length: 5, nullable: true })
  eventTime!: string | null;

  @Column({ type: 'int' })
  guests!: number;

  /** Where to deliver or serve; null when collected. */
  @Column({ type: 'varchar', length: 400, nullable: true })
  venue!: string | null;

  @Column({ type: 'jsonb' })
  lines!: CateringLine[];

  @Column({ type: 'bigint', transformer: moneyTransformer })
  totalMinor!: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  payments!: CateringPayment[];

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  paidMinor!: number;

  @Column({ type: 'varchar', length: 12, default: 'QUOTE' })
  status!: CateringStatus;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  cancelReason!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

export const CATERING_ENTITIES = [CateringOrderEntity];
