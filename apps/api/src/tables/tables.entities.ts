import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** A room or area of a branch (Phase 2, tables): Inside, Terrace, Bar. */
@Entity('floor_plan')
@Index('IDX_FLOOR_PLAN_BRANCH', ['tenantId', 'branchId'])
export class FloorPlanEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  /** Grid size of the drawing, in cells. */
  @Column({ type: 'int', default: 12 })
  width!: number;

  @Column({ type: 'int', default: 8 })
  height!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

/**
 * A table on a floor plan. The till puts `label` on the order (as before)
 * and its id; the label is unique per branch among tables in use.
 */
@Entity('dining_table')
@Index('UQ_DINING_TABLE_LABEL', ['tenantId', 'branchId', 'label'], { unique: true, where: '"archivedAt" IS NULL' })
@Check('CHK_DINING_TABLE_SEATS', `"seats" >= 1 AND "seats" <= 100`)
@Check('CHK_DINING_TABLE_SHAPE', `"shape" IN ('SQUARE', 'ROUND', 'LONG')`)
export class DiningTableEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  floorPlanId!: string;

  /** What staff call it and the till prints: "4", "T12", "Bar 2". */
  @Column({ type: 'varchar', length: 20 })
  label!: string;

  @Column({ type: 'int', default: 4 })
  seats!: number;

  @Column({ type: 'varchar', length: 8, default: 'SQUARE' })
  shape!: 'SQUARE' | 'ROUND' | 'LONG';

  /** Position on the plan grid (top-left cell) and size in cells. */
  @Column({ type: 'int', default: 0 })
  x!: number;

  @Column({ type: 'int', default: 0 })
  y!: number;

  @Column({ type: 'int', default: 1 })
  w!: number;

  @Column({ type: 'int', default: 1 })
  h!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

export const TABLE_ENTITIES = [FloorPlanEntity, DiningTableEntity];
