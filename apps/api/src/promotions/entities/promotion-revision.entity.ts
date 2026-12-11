import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { PromotionDefinition } from '@dineflow/promotion-core';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { PromotionEntity } from './promotion.entity.js';

/** An approved version of a promotion, exactly as the engine reads it. Never changed afterwards. */
@Entity('promotion_revision')
@Index('UQ_PROMOTION_REVISION', ['promotionId', 'version'], { unique: true })
export class PromotionRevisionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  promotionId!: string;

  @ManyToOne(() => PromotionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'promotionId' })
  promotion?: PromotionEntity;

  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'jsonb' })
  definition!: PromotionDefinition;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  approvedBy!: string | null;
}
