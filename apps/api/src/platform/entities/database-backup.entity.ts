import { Column, Entity } from 'typeorm';
import type { DatabaseBackupStatus, DatabaseBackupTrigger } from '@dineflow/shared-types';
import { BaseEntity, ID_LENGTH } from '../../base.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * Record of an automated or manual cloud database + tax document backup run.
 */
@Entity('database_backup')
export class DatabaseBackupEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 16 })
  status!: DatabaseBackupStatus;

  @Column({ type: 'varchar', length: 16 })
  trigger!: DatabaseBackupTrigger;

  @Column({ type: 'varchar', length: 16, default: 'pg_dump' })
  method!: 'pg_dump' | 'logical';

  @Column({ type: 'varchar', length: 260, nullable: true })
  databaseKey!: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  databaseBytes!: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  databaseSha256!: string | null;

  @Column({ type: 'varchar', length: 260, nullable: true })
  documentsKey!: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  documentsBytes!: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  documentsSha256!: string | null;

  @Column({ type: 'int', default: 0 })
  taxDocumentCount!: number;

  @Column({ type: 'int', default: 0 })
  durationMs!: number;

  @Column({ type: 'int', default: 0 })
  prunedCount!: number;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  error!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  triggeredByUserId!: string | null;
}
