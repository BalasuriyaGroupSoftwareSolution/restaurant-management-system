import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * A staff member's time at work: clocked in and out on a till, or added by
 * a manager. Corrections keep who changed it and why; a wrong entry is
 * voided, never deleted.
 */
@Entity('attendance_entry')
@Index('UQ_ATTENDANCE_POS_ENTRY', ['tenantId', 'posEntryId'], { unique: true, where: '"posEntryId" IS NOT NULL' })
@Index('IDX_ATTENDANCE_BRANCH', ['tenantId', 'branchId', 'clockInAt'])
@Index('IDX_ATTENDANCE_STAFF', ['tenantId', 'staffMemberId', 'clockInAt'])
@Check('CHK_ATTENDANCE_TIMES', `"clockOutAt" IS NULL OR "clockOutAt" > "clockInAt"`)
@Check('CHK_ATTENDANCE_SOURCE', `"source" IN ('TILL', 'MANUAL')`)
export class AttendanceEntryEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffMemberId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  terminalId!: string | null;

  /** The till's own id for the entry, so a resend never makes a second one. */
  @Column({ type: 'varchar', length: 36, nullable: true })
  posEntryId!: string | null;

  @Column({ type: 'varchar', length: 8 })
  source!: 'TILL' | 'MANUAL';

  @Column({ type: 'timestamptz' })
  clockInAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  clockOutAt!: Date | null;

  @Column({ type: 'int', default: 1 })
  version!: number;

  /** Set when a manager changed the times; the till no longer overwrites them. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  correctedBy!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  correctionReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;
}

/** One planned shift on a branch's weekly roster. */
@Entity('roster_shift')
@Index('IDX_ROSTER_BRANCH_DATE', ['tenantId', 'branchId', 'date'])
@Check('CHK_ROSTER_SHIFT', `"breakMinutes" >= 0 AND "breakMinutes" <= 600 AND "startTime" <> "endTime"`)
export class RosterShiftEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffMemberId!: string;

  @Column({ type: 'date' })
  date!: string;

  /** HH:MM local time. An end before the start runs past midnight. */
  @Column({ type: 'varchar', length: 5 })
  startTime!: string;

  @Column({ type: 'varchar', length: 5 })
  endTime!: string;

  @Column({ type: 'int', default: 0 })
  breakMinutes!: number;

  @Column({ type: 'varchar', length: 120, nullable: true })
  note!: string | null;

  /** Staff see the shift once the week is published. */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;
}

export const STAFF_TIME_ENTITIES = [AttendanceEntryEntity, RosterShiftEntity];
