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

export type LeaveKind = 'ANNUAL' | 'CASUAL' | 'SICK' | 'UNPAID' | 'OTHER';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/**
 * Time off asked for by (or for) a staff member. A manager approves or
 * rejects it; nothing is deleted, a mistake is cancelled with a reason.
 */
@Entity('leave_request')
@Index('IDX_LEAVE_BRANCH_DATE', ['tenantId', 'branchId', 'fromDate'])
@Index('IDX_LEAVE_STAFF', ['tenantId', 'staffMemberId', 'fromDate'])
@Check('CHK_LEAVE_DATES', `"toDate" >= "fromDate"`)
@Check('CHK_LEAVE_DAYS', `"days" > 0 AND "days" <= 366`)
@Check('CHK_LEAVE_KIND', `"kind" IN ('ANNUAL', 'CASUAL', 'SICK', 'UNPAID', 'OTHER')`)
@Check('CHK_LEAVE_STATUS', `"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`)
export class LeaveRequestEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffMemberId!: string;

  @Column({ type: 'varchar', length: 8 })
  kind!: LeaveKind;

  @Column({ type: 'date' })
  fromDate!: string;

  @Column({ type: 'date' })
  toDate!: string;

  /** Working days off; a half day is 0.5. */
  @Column({ type: 'numeric', precision: 5, scale: 1, transformer: { to: (v: number) => v, from: (v: string | null) => (v === null ? 0 : Number(v)) } })
  days!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: LeaveStatus;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  requestedBy!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  decidedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  decisionNote!: string | null;
}

/**
 * The restaurant's own rules for overtime and staff meals. DineFlow does not
 * assume a legal limit: the owner enters the hours their contracts use.
 */
@Entity('staff_policy')
@Index('UQ_STAFF_POLICY', ['tenantId'], { unique: true })
export class StaffPolicyEntity extends TenantOwnedEntity {
  /** Worked minutes in one day after which the rest is overtime; null = no daily rule. */
  @Column({ type: 'int', nullable: true })
  dailyOvertimeAfterMinutes!: number | null;

  /** Worked minutes in one week (Monday to Sunday) after which the rest is overtime; null = no weekly rule. */
  @Column({ type: 'int', nullable: true })
  weeklyOvertimeAfterMinutes!: number | null;

  /** Staff meal value allowed for each day someone works. */
  @Column({ type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  mealAllowancePerDayMinor!: number;
}

/**
 * A staff meal, at menu value. Never changed: a mistake gets a reversing
 * row (negative value, reversalOf set).
 */
@Entity('staff_meal')
@Index('IDX_STAFF_MEAL_DATE', ['tenantId', 'branchId', 'date'])
@Index('UQ_STAFF_MEAL_REVERSAL', ['tenantId', 'reversalOf'], { unique: true, where: '"reversalOf" IS NOT NULL' })
export class StaffMealEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  staffMemberId!: string;

  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'bigint', transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  valueMinor!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  reversalOf!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  recordedBy!: string;
}

export const STAFF_TIME_ENTITIES = [AttendanceEntryEntity, RosterShiftEntity, LeaveRequestEntity, StaffPolicyEntity, StaffMealEntity];
