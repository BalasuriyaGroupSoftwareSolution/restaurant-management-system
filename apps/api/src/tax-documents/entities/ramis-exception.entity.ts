import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

export const RamisExceptionKind = {
  /** Documents could not be sent (link down, authority not answering). Open until a send succeeds. */
  LinkDown: 'LINK_DOWN',
  /** The authority refused a document. */
  Rejected: 'REJECTED',
  /** Documents were filed by CSV upload or the e-Service instead of the link. */
  FiledManually: 'FILED_MANUALLY',
} as const;
export type RamisExceptionKind = (typeof RamisExceptionKind)[keyof typeof RamisExceptionKind];

/**
 * The exception register: every time filing did not go the normal way. What
 * happened, when it started and ended, which documents, how they were filed
 * and who confirmed it. This is the record to show IRD.
 */
@Entity('ramis_exception')
@Index('IDX_RAMIS_EXCEPTION_OPEN', ['tenantId', 'kind', 'endedAt'])
export class RamisExceptionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 16 })
  kind!: RamisExceptionKind;

  @Column({ type: 'timestamptz' })
  startedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt!: Date | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  documentIds!: string[];

  @Column({ type: 'varchar', length: 1000 })
  detail!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  confirmedBy!: string | null;
}
