import { Column, Entity, Index } from 'typeorm';
import type { Permission, StaffRole } from '@dineflow/shared-types';
import { TenantOwnedEntity } from './tenant-owned.entity.js';

/**
 * A tenant's own permission list for one role. A role with no row uses
 * DEFAULT_ROLE_PERMISSIONS from @dineflow/shared-types.
 */
@Entity('role_permissions')
@Index('UQ_ROLE_PERMISSIONS_TENANT_ROLE', ['tenantId', 'role'], { unique: true })
export class RolePermissionsEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 16 })
  role!: StaffRole;

  @Column({ type: 'text', array: true })
  permissions!: Permission[];

  @Column({ type: 'smallint' })
  maxDiscountPercent!: number;

  /** Goes up by 1 on every change; terminals compare it to know their copy is stale. */
  @Column({ type: 'int' })
  version!: number;
}
