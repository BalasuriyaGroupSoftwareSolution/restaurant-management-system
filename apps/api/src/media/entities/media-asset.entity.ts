import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../base.entity.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';

@Entity('media_asset')
export class MediaAssetEntity extends BaseEntity {
  @Column({ type: 'text' })
  storageKey!: string;

  @Column({ type: 'varchar', length: 255 })
  fileName!: string;

  @Column({ type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({
    type: 'bigint',
    default: 0,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => Number(value),
    },
  })
  fileSize!: number;

  @Index('IDX_MEDIA_ASSET_USER_ID')
  @Column({ type: 'varchar', length: 50, nullable: false })
  userId!: string;

  @ManyToOne(() => UserEntity, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user!: UserEntity;
}
