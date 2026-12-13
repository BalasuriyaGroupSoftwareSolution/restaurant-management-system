import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';

export type ReservationStatus = 'BOOKED' | 'SEATED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
export type DepositStatus = 'NONE' | 'PAID' | 'REFUNDED' | 'KEPT';

/** A table booking (reservations module). Times are instants; the branch's time zone turns them into local times. */
@Entity('reservation')
@Index('IDX_RESERVATION_BRANCH_TIME', ['tenantId', 'branchId', 'startsAt'])
@Index('UQ_RESERVATION_REFERENCE', ['tenantId', 'reference'], { unique: true })
@Check('CHK_RESERVATION_STATUS', `"status" IN ('BOOKED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')`)
@Check('CHK_RESERVATION_SOURCE', `"source" IN ('STAFF', 'ONLINE')`)
@Check('CHK_RESERVATION_PARTY', `"partySize" >= 1 AND "partySize" <= 500`)
@Check('CHK_RESERVATION_DURATION', `"durationMinutes" >= 15 AND "durationMinutes" <= 720`)
@Check('CHK_RESERVATION_DEPOSIT', `"depositMinor" >= 0 AND "depositStatus" IN ('NONE', 'PAID', 'REFUNDED', 'KEPT')`)
export class ReservationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  /** Short code the guest quotes, e.g. K7Q2MD. */
  @Column({ type: 'varchar', length: 8 })
  reference!: string;

  @Column({ type: 'varchar', length: 120 })
  guestName!: string;

  @Column({ type: 'varchar', length: 30 })
  guestPhone!: string;

  @Column({ type: 'int' })
  partySize!: number;

  @Column({ type: 'timestamptz' })
  startsAt!: Date;

  @Column({ type: 'int', default: 90 })
  durationMinutes!: number;

  /** Tables held for it (dining_table ids); empty = not assigned yet. */
  @Column({ type: 'varchar', array: true, default: () => "'{}'" })
  tableIds!: string[];

  @Column({ type: 'varchar', length: 10, default: 'BOOKED' })
  status!: ReservationStatus;

  @Column({ type: 'varchar', length: 8, default: 'STAFF' })
  source!: 'STAFF' | 'ONLINE';

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  /** A deposit taken outside DineFlow (bank transfer, card at the counter); recorded, not charged here. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  depositMinor!: number;

  @Column({ type: 'varchar', length: 10, default: 'NONE' })
  depositStatus!: DepositStatus;

  @Column({ type: 'timestamptz', nullable: true })
  seatedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  cancelReason!: string | null;
}

/** Someone waiting for a table now (walk-ins when the room is full). */
@Entity('waitlist_entry')
@Index('IDX_WAITLIST_BRANCH', ['tenantId', 'branchId', 'status'])
@Check('CHK_WAITLIST_STATUS', `"status" IN ('WAITING', 'SEATED', 'LEFT')`)
@Check('CHK_WAITLIST_PARTY', `"partySize" >= 1 AND "partySize" <= 500`)
export class WaitlistEntryEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 120 })
  guestName!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  guestPhone!: string | null;

  @Column({ type: 'int' })
  partySize!: number;

  /** The wait the guest was told, in minutes. */
  @Column({ type: 'int', nullable: true })
  quotedMinutes!: number | null;

  @Column({ type: 'varchar', length: 8, default: 'WAITING' })
  status!: 'WAITING' | 'SEATED' | 'LEFT';

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;
}

/** Per-branch booking rules. No row = online booking off and the defaults below. */
@Entity('reservation_settings')
@Index('UQ_RESERVATION_SETTINGS_BRANCH', ['tenantId', 'branchId'], { unique: true })
@Check('CHK_RESERVATION_SETTINGS', `"slotMinutes" IN (15, 30, 60) AND "durationMinutes" BETWEEN 15 AND 720 AND "maxPartySize" BETWEEN 1 AND 500 AND "horizonDays" BETWEEN 1 AND 365 AND "minNoticeMinutes" BETWEEN 0 AND 10080`)
export class ReservationSettingsEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  /** Guests can book on the public booking page. */
  @Column({ type: 'boolean', default: false })
  onlineEnabled!: boolean;

  @Column({ type: 'int', default: 30 })
  slotMinutes!: number;

  @Column({ type: 'int', default: 90 })
  durationMinutes!: number;

  /** First and last time a guest can book online, local "HH:MM". */
  @Column({ type: 'varchar', length: 5, default: '11:00' })
  firstTime!: string;

  @Column({ type: 'varchar', length: 5, default: '21:00' })
  lastTime!: string;

  /** Largest party that can book online; bigger groups call. */
  @Column({ type: 'int', default: 8 })
  maxPartySize!: number;

  @Column({ type: 'int', default: 60 })
  horizonDays!: number;

  @Column({ type: 'int', default: 60 })
  minNoticeMinutes!: number;

  /** Shown to guests on the booking page (dress code, deposit rules). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  guestNote!: string | null;
}

export const RESERVATION_ENTITIES = [ReservationEntity, WaitlistEntryEntity, ReservationSettingsEntity];
