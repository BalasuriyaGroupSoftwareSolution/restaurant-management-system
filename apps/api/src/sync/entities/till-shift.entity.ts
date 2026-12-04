import { Column, Entity, Index } from 'typeorm';
import type { PosShift } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * The cloud's copy of a till shift (one cash drawer session, opened with a
 * float and closed with a cash count). The highest version wins, like orders.
 */
@Entity('till_shift')
@Index('UQ_TILL_SHIFT_POS_ID', ['tenantId', 'posShiftId'], { unique: true })
@Index('IDX_TILL_SHIFT_BRANCH_DATE', ['tenantId', 'branchId', 'businessDate'])
export class TillShiftEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  @Column({ type: 'varchar', length: 36 })
  posShiftId!: string;

  @Column({ type: 'varchar', length: 8 })
  status!: string;

  @Column({ type: 'date' })
  businessDate!: string;

  @Column({ type: 'timestamptz' })
  openedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  openingFloatMinor!: number;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  expectedCashMinor!: number | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  countedCashMinor!: number | null;

  /** Counted minus expected. Negative = cash short. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  varianceMinor!: number | null;

  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'jsonb' })
  snapshot!: PosShift;
}
