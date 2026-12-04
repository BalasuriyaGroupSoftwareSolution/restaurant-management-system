import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { Exclude } from 'class-transformer';
import { StaffRole } from '@dineflow/shared-types';
import { TenantOwnedEntity } from './tenant-owned.entity.js';
import { BranchEntity } from './branch.entity.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';

/**
 * A person who works for a tenant.
 *
 * `userId` links to a cloud login (owners, managers using the dashboard). Till
 * staff may have no cloud login at all and only a POS PIN. `branchId` null
 * means the role applies to every branch.
 */
@Entity('staff_member')
@Index('UQ_STAFF_TENANT_USER', ['tenantId', 'userId'], { unique: true, where: '"userId" IS NOT NULL' })
export class StaffMemberEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  userId!: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'userId' })
  user?: UserEntity;

  @Column({ type: 'varchar', length: 100 })
  displayName!: string;

  @Column({ type: 'varchar', length: 16 })
  role!: StaffRole;

  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId!: string | null;

  @ManyToOne(() => BranchEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'branchId' })
  branch?: BranchEntity;

  /** bcrypt hash of the POS PIN. Sent to paired terminals so staff can log in offline. */
  @Exclude()
  @Column({ type: 'varchar', length: 100, nullable: true })
  pinHash!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pinUpdatedAt!: Date | null;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}
