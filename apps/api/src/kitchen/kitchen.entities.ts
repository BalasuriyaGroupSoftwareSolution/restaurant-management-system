import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * A kitchen station (Phase 2, KDS). Products name their station by `code`
 * (product.kitchenStation); this gives it a name, a target time for the
 * kitchen screen and the kitchen report, and the branches it is used at.
 * Archived, never deleted: old tickets keep their code.
 */
@Entity('kitchen_station')
@Index('UQ_KITCHEN_STATION_CODE', ['tenantId', 'code'], { unique: true, where: '"archivedAt" IS NULL' })
@Check('CHK_KITCHEN_STATION_TARGET', `"targetMinutes" >= 1 AND "targetMinutes" <= 240`)
export class KitchenStationEntity extends TenantOwnedEntity {
  /** Upper case, as products use it, e.g. GRILL, BAR, MAIN. */
  @Column({ type: 'varchar', length: 40 })
  code!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  /** A ticket not ready after this many minutes is late (amber at 2/3 of it). */
  @Column({ type: 'int', default: 15 })
  targetMinutes!: number;

  /** Empty = every branch. */
  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

export const KITCHEN_ENTITIES = [KitchenStationEntity];
