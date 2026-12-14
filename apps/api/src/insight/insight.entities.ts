import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** A group of branches (for example "Colombo" or "South") for comparing and rolling up figures. */
@Entity('region')
@Index('UQ_REGION_NAME', ['tenantId', 'name'], { unique: true })
export class RegionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 60 })
  name!: string;
}

/** Which region a branch belongs to (one at most). Kept apart from the branch row on purpose. */
@Entity('branch_region')
@Index('UQ_BRANCH_REGION_BRANCH', ['tenantId', 'branchId'], { unique: true })
@Index('IDX_BRANCH_REGION_REGION', ['tenantId', 'regionId'])
export class BranchRegionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  regionId!: string;
}

export const INSIGHT_ENTITIES = [RegionEntity, BranchRegionEntity];
