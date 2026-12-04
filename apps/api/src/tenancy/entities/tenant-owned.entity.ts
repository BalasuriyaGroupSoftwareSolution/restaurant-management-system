import { Column, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity, ID_LENGTH } from '../../base.entity.js';
import { TenantEntity } from './tenant.entity.js';

/**
 * Base class for every row that belongs to one tenant.
 *
 * Rule for the whole codebase: every query on a tenant-owned table filters by
 * `tenantId`, and the tenant id always comes from the request's tenant context
 * (see TenantContextGuard) or the paired terminal, never from the request body.
 */
export abstract class TenantOwnedEntity extends BaseEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  tenantId!: string;

  @ManyToOne(() => TenantEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenantId' })
  tenant?: TenantEntity;
}
