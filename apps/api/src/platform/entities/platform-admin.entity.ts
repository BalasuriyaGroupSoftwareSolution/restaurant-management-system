import { Column, Entity, Index } from 'typeorm';
import { PlatformRole } from '@dineflow/shared-types';
import { BaseEntity, ID_LENGTH } from '../../base.entity.js';

/**
 * A Balasuriya Group staff member who can use the Platform area.
 * Deliberately separate from restaurant staff (staff_member): a platform admin
 * is not a member of any restaurant and gets no restaurant role.
 */
@Entity('platform_admin')
export class PlatformAdminEntity extends BaseEntity {
  @Index('UQ_PLATFORM_ADMIN_USER', { unique: true })
  @Column({ type: 'varchar', length: ID_LENGTH })
  userId!: string;

  @Column({ type: 'varchar', length: 16 })
  role!: PlatformRole;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  /** userId of the SUPER admin who added this one; null when added from the command line. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}
