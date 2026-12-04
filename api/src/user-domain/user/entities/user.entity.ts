import { Column, Entity, Index } from 'typeorm';
import { Exclude } from 'class-transformer';
import { BaseEntity } from '../../../base.entity.js';
import { AccountStatus } from '../enums/account-status.enum.js';
import { AuthProvider } from '../../../auth/enums/auth-provider.enum.js';
import type { User as UserInterface } from '../interfaces/user.interface.js';

@Entity('user')
export class UserEntity extends BaseEntity implements UserInterface {
  @Column({ type: 'varchar', length: 254, unique: true })
  email!: string;

  @Exclude()
  @Column({ type: 'varchar', nullable: true })
  passwordHash!: string | null;

  @Column({ type: 'enum', enum: AccountStatus, default: AccountStatus.Pending })
  status!: AccountStatus;

  @Exclude()
  @Column({ type: 'varchar', nullable: true })
  refreshTokenHash!: string | null;

  @Column({ type: 'int', default: 1 })
  resetTokenVersion!: number;

  @Column({ type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ type: 'varchar', length: 100 })
  lastName!: string;

  @Column({ nullable: true, type: 'text' })
  profilePicKey!: string | null;

  profilePicUrl?: string;

  @Column({ type: 'varchar', length: 50, default: AuthProvider.Local })
  authProvider!: AuthProvider;

  @Index('IDX_USER_GOOGLE_ID', { unique: true, where: '"googleId" IS NOT NULL' })
  @Column({ type: 'varchar', nullable: true })
  googleId!: string | null;

  @Index('IDX_USER_FACEBOOK_ID', { unique: true, where: '"facebookId" IS NOT NULL' })
  @Column({ type: 'varchar', nullable: true })
  facebookId!: string | null;

  @Index('IDX_USER_GITHUB_ID', { unique: true, where: '"githubId" IS NOT NULL' })
  @Column({ type: 'varchar', nullable: true })
  githubId!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  passwordLastUpdated!: Date | null;
}
