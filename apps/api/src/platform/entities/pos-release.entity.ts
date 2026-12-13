import { Column, Entity, Index } from 'typeorm';
import { BaseEntity, ID_LENGTH } from '../../base.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * A published DineFlow POS desktop installer release for till auto-update.
 */
@Entity('pos_release')
@Index('UQ_POS_RELEASE_VERSION_CHANNEL', ['version', 'channel'], { unique: true })
export class PosReleaseEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 32 })
  version!: string;

  @Column({ type: 'varchar', length: 24, default: 'stable' })
  channel!: string;

  @Column({ type: 'varchar', length: 160 })
  fileName!: string;

  @Column({ type: 'varchar', length: 500 })
  downloadUrl!: string;

  /** Base64 SHA-512 hash (matches electron-builder latest.yml). */
  @Column({ type: 'varchar', length: 128 })
  sha512!: string;

  /** Optional hex SHA-256 hash (matches release-pos.yml .sha256 file). */
  @Column({ type: 'varchar', length: 64, nullable: true })
  sha256!: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  sizeBytes!: number | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  releaseNotes!: string | null;

  @Column({ type: 'boolean', default: false })
  mandatory!: boolean;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  /**
   * Staged rollout: the share of tills (0-100) that are offered this release.
   * Each till always lands in the same bucket for a release, so raising the
   * number only ever adds tills. Tills outside it get the previous release.
   */
  @Column({ type: 'smallint', default: 100 })
  rolloutPercent!: number;

  @Column({ type: 'timestamptz' })
  publishedAt!: Date;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  publishedByUserId!: string | null;
}
