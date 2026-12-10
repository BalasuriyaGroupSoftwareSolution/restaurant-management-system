import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { Exclude } from 'class-transformer';
import { TerminalStatus } from '@dineflow/shared-types';
import { TenantOwnedEntity } from './tenant-owned.entity.js';
import { BranchEntity } from './branch.entity.js';

/**
 * One POS installation (one Windows PC or tablet at a till).
 *
 * A terminal issues receipts only, numbered with its code (e.g. T2-000431).
 * VAT tax invoices are issued and numbered in the cloud, never on a terminal.
 */
@Entity('terminal')
@Index('UQ_TERMINAL_BRANCH_CODE', ['branchId', 'code'], { unique: true })
export class TerminalEntity extends TenantOwnedEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @ManyToOne(() => BranchEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'branchId' })
  branch?: BranchEntity;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  /** Code within the branch, e.g. "T1". Used in receipt numbers. */
  @Column({ type: 'varchar', length: 4 })
  code!: string;

  @Column({ type: 'varchar', length: 16, default: TerminalStatus.UNPAIRED })
  status!: TerminalStatus;

  /** HMAC of the one-time pairing code; cleared once used. */
  @Exclude()
  @Index('UQ_TERMINAL_PAIRING_CODE', { unique: true, where: '"pairingCodeHash" IS NOT NULL' })
  @Column({ type: 'varchar', length: 64, nullable: true })
  pairingCodeHash!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pairingCodeExpiresAt!: Date | null;

  /** HMAC of the device secret the POS holds. */
  @Exclude()
  @Column({ type: 'varchar', length: 64, nullable: true })
  deviceSecretHash!: string | null;

  /** Free text the POS reports when pairing, e.g. the Windows computer name. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  deviceLabel!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pairedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt!: Date | null;

  /** Version of the POS desktop app reported on check-in (e.g. "0.1.0"). */
  @Column({ type: 'varchar', length: 32, nullable: true })
  appVersion!: string | null;

  /** When it was disabled or reported lost. */
  @Column({ type: 'timestamptz', nullable: true })
  deactivatedAt!: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  deactivationReason!: string | null;
}
