import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

export type FeedbackStatus = 'NEW' | 'IN_PROGRESS' | 'RESOLVED';
export const FEEDBACK_TOPICS = ['FOOD', 'SERVICE', 'SPEED', 'CLEANLINESS', 'VALUE', 'OTHER'] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

/**
 * What a guest thought of a visit or an order: a 1 to 5 rating, an optional
 * comment and contact. A low rating is a complaint the branch follows up;
 * the note says what was done. Never deleted.
 */
@Entity('feedback')
@Index('IDX_FEEDBACK_BRANCH', ['tenantId', 'branchId', 'createdAt'])
@Index('UQ_FEEDBACK_RECEIPT', ['tenantId', 'branchId', 'receiptNo'], { unique: true, where: '"receiptNo" IS NOT NULL' })
@Check('CHK_FEEDBACK_RATING', `"rating" BETWEEN 1 AND 5`)
@Check('CHK_FEEDBACK_STATUS', `"status" IN ('NEW', 'IN_PROGRESS', 'RESOLVED')`)
export class FeedbackEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'int' })
  rating!: number;

  @Column({ type: 'varchar', length: 12, nullable: true })
  topic!: FeedbackTopic | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  comment!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  guestName!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  guestPhone!: string | null;

  /** The guest agreed to be contacted about this feedback. */
  @Column({ type: 'boolean', default: false })
  mayContact!: boolean;

  /** From the QR code on a receipt; one feedback per receipt. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  receiptNo!: string | null;

  @Column({ type: 'varchar', length: 12, default: 'NEW' })
  status!: FeedbackStatus;

  /** What the restaurant did about it (staff only). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  followUp!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  resolvedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;
}

export const FEEDBACK_ENTITIES = [FeedbackEntity];
