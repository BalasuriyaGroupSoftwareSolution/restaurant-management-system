import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

export interface StockTransferLine {
  stockItemId: string;
  name: string;
  unitCode: string;
  quantityMilli: number;
  unitCostMinor: number | null;
}

/** Stock sent from one branch to another (advanced stock). Never edited: send it back to undo. */
@Entity('stock_transfer')
@Index('UQ_STOCK_TRANSFER_NUMBER', ['tenantId', 'number'], { unique: true })
@Index('IDX_STOCK_TRANSFER_AT', ['tenantId', 'at'])
@Check('CHK_STOCK_TRANSFER_BRANCHES', `"fromBranchId" <> "toBranchId"`)
export class StockTransferEntity extends TenantOwnedEntity {
  /** TR-00001, counting up per restaurant. */
  @Column({ type: 'varchar', length: 16 })
  number!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  fromBranchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  toBranchId!: string;

  @Column({ type: 'jsonb' })
  lines!: StockTransferLine[];

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  by!: string;

  @Column({ type: 'timestamptz' })
  at!: Date;
}
