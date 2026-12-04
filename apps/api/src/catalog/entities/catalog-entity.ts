import { Column, VersionColumn } from 'typeorm';
import { SyncTxidColumn } from './sync-txid.column.js';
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

  /** Set by the database on every insert and update; the POS menu feed reads changes in this order (Stage 5). */
  @SyncTxidColumn()
  syncTxid?: string;
}
