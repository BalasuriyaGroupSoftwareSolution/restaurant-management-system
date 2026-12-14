import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

const milli = { to: (v: number) => v, from: (v: string) => Number(v) };

/**
 * A delivery with a batch number and expiry date (advanced stock). The
 * stock level itself stays in the movement ledger; how much of each batch
 * is left is worked out first-expiring-first-used from the branch's level.
 */
@Entity('stock_batch')
@Index('UQ_STOCK_BATCH_NO', ['tenantId', 'branchId', 'stockItemId', 'batchNo'], { unique: true })
@Index('IDX_STOCK_BATCH_EXPIRY', ['tenantId', 'branchId', 'expiresOn'])
@Check('CHK_STOCK_BATCH_QTY', `"receivedMilli" > 0`)
export class StockBatchEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'varchar', length: 60 })
  batchNo!: string;

  @Column({ type: 'date' })
  expiresOn!: string;

  @Column({ type: 'bigint', transformer: milli })
  receivedMilli!: number;

  @Column({ type: 'timestamptz' })
  receivedAt!: Date;

  /** Set when what was left of it was written off as waste. */
  @Column({ type: 'timestamptz', nullable: true })
  writtenOffAt!: Date | null;

  @Column({ type: 'bigint', transformer: milli, default: 0 })
  writtenOffMilli!: number;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;
}

export interface RecipeVersionLine {
  stockItemId: string;
  variantId: string | null;
  quantityMilli: number;
  /** The item's cost when this version was saved. */
  unitCostMinor: number | null;
}

/** Every saved recipe, kept as a numbered version. Never changed. */
@Entity('recipe_version')
@Index('UQ_RECIPE_VERSION', ['tenantId', 'productId', 'version'], { unique: true })
export class RecipeVersionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'jsonb' })
  lines!: RecipeVersionLine[];

  @Column({ type: 'varchar', length: ID_LENGTH })
  savedBy!: string;
}

/**
 * When a branch has run out of an ingredient, a sale uses the substitute
 * instead, at this ratio (thousandths of the substitute per one unit).
 */
@Entity('stock_substitution')
@Index('UQ_STOCK_SUBSTITUTION', ['tenantId', 'stockItemId'], { unique: true, where: `"active"` })
@Check('CHK_STOCK_SUBSTITUTION', `"ratioMilli" > 0 AND "stockItemId" <> "substituteId"`)
export class StockSubstitutionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  substituteId!: string;

  @Column({ type: 'int' })
  ratioMilli!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

export const STOCK_ADVANCED_ENTITIES = [StockBatchEntity, RecipeVersionEntity, StockSubstitutionEntity];
