import { Column, VersionColumn } from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * Base for catalog rows. Rows are archived, never deleted, so tills that were
 * offline can still learn that an item went away (sync, Stage 5), and old
 * orders still point at a real row.
 */
export abstract class CatalogEntity extends TenantOwnedEntity {
  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  /** Goes up on every change; the sync feed uses it with updatedAt. */
  @VersionColumn()
  revision!: number;
}
