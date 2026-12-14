import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, IsNull, LessThanOrEqual, MoreThanOrEqual, type EntityManager } from 'typeorm';
import { SyncPushStatus, type SyncPushResult } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { StaffMemberEntity } from '../tenancy/entities/staff-member.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { isLocalDate, isLocalTime, localDateOf, localToInstant, minutesOf } from '../reservations/zoned-time.js';
import { AttendanceEntryEntity, LeaveRequestEntity, RosterShiftEntity, StaffMealEntity, StaffPolicyEntity, type LeaveKind, type LeaveStatus } from './staff-time.entities.js';
import { csvCell } from '../vouchers/voucher-rules.js';
import { generateShortId } from '../utils/id-generator.util.js';

/** What a till sends when someone clocks in or out. */
export interface TillAttendance {
  id: string;
  staffMemberId: string;
  clockInAt: string;
  clockOutAt: string | null;
  version: number;
}

const POS_ID = /^[A-Za-z0-9_-]{8,36}$/;
const MAX_SHIFT_MS = 24 * 3600_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

/** Planned minutes of a roster shift (end before start runs past midnight). */
export function plannedMinutes(start: string, end: string, breakMinutes: number): number {
  let span = minutesOf(end) - minutesOf(start);
  if (span <= 0) span += 24 * 60;
  return Math.max(0, span - breakMinutes);
}

/**
 * Overtime from worked minutes per day. In each week (Monday to Sunday)
 * overtime is the larger of the daily rule (minutes over the daily limit,
 * added up) and the weekly rule (minutes over the weekly limit), so the
 * same minutes are never paid twice.
 */
export function overtimeMinutes(perDay: Map<string, number>, dailyAfter: number | null, weeklyAfter: number | null): number {
  if (dailyAfter === null && weeklyAfter === null) return 0;
  const weeks = new Map<string, { daily: number; total: number }>();
  for (const [date, minutes] of perDay) {
    const wd = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = addDays(date, -wd);
    const w = weeks.get(monday) ?? { daily: 0, total: 0 };
    w.total += minutes;
    if (dailyAfter !== null) w.daily += Math.max(0, minutes - dailyAfter);
    weeks.set(monday, w);
  }
  let sum = 0;
  for (const w of weeks.values()) sum += Math.max(w.daily, weeklyAfter === null ? 0 : Math.max(0, w.total - weeklyAfter));
  return sum;
}

/** Attendance (clock in and out, hours worked) and weekly rosters (Phase 4). */
@Injectable()
export class StaffTimeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private async branch(m: EntityManager, ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const b = await m.findOne(BranchEntity, { where: { tenantId: ctx.tenantId, id: branchId } });
    if (!b) throw new NotFoundException('Branch not found');
    const t = await m.findOneByOrFail(TenantEntity, { id: ctx.tenantId });
    return { branch: b, tz: b.timeZone ?? t.timeZone };
  }

  private async staffFor(m: EntityManager, tenantId: string, branchId: string) {
    const rows = await m.find(StaffMemberEntity, { where: { tenantId, active: true }, order: { displayName: 'ASC' } });
    return rows.filter((s) => s.branchId === null || s.branchId === branchId);
  }

  // ---------- attendance from tills ----------

  /** Applies a clock in or out sent by a till (inside the sync transaction). */
  async applyFromTill(m: EntityManager, terminal: TerminalEntity, aggregateId: string, payload: unknown): Promise<Omit<SyncPushResult, 'idempotencyKey'>> {
    const a = payload as Partial<TillAttendance> | null;
    const clockIn = typeof a?.clockInAt === 'string' ? new Date(a.clockInAt) : null;
    const clockOut = typeof a?.clockOutAt === 'string' ? new Date(a.clockOutAt) : null;
    if (!a || a.id !== aggregateId || !POS_ID.test(a.id) || typeof a.staffMemberId !== 'string' || !clockIn || Number.isNaN(clockIn.getTime()) || !Number.isInteger(a.version)) {
      return { status: SyncPushStatus.Rejected, error: 'Attendance is incomplete or invalid' };
    }
    if (clockOut && (Number.isNaN(clockOut.getTime()) || clockOut <= clockIn || clockOut.getTime() - clockIn.getTime() > MAX_SHIFT_MS)) {
      return { status: SyncPushStatus.Rejected, error: 'Clock out must be after clock in, within 24 hours' };
    }
    const staff = await m.findOne(StaffMemberEntity, { where: { tenantId: terminal.tenantId, id: a.staffMemberId } });
    if (!staff) return { status: SyncPushStatus.Rejected, error: 'Unknown staff member' };
    const existing = await m.findOne(AttendanceEntryEntity, { where: { tenantId: terminal.tenantId, posEntryId: a.id }, lock: { mode: 'pessimistic_write' } });
    if (existing && (existing.terminalId !== terminal.id || existing.staffMemberId !== a.staffMemberId)) return { status: SyncPushStatus.Rejected, error: 'This entry belongs to another till' };
    // A manager's correction (or void) wins over the till.
    if (existing && (existing.version >= a.version! || existing.correctedBy || existing.voidedAt)) return { status: SyncPushStatus.Stale };
    await m.save(
      m.create(AttendanceEntryEntity, {
        ...(existing ? { id: existing.id } : {}),
        tenantId: terminal.tenantId,
        branchId: terminal.branchId,
        staffMemberId: a.staffMemberId,
        terminalId: terminal.id,
        posEntryId: a.id,
        source: 'TILL',
        clockInAt: clockIn,
        clockOutAt: clockOut,
        version: a.version!,
        correctedBy: null,
        correctionReason: null,
        voidedAt: null,
      }),
    );
    return { status: SyncPushStatus.Applied };
  }

  // ---------- attendance in the portal ----------

  /** Entries that started between two local dates, hours per person, and who is clocked in now. */
  async attendance(ctx: TenantContext, branchId: string, from: string, to: string) {
    if (!isLocalDate(from) || !isLocalDate(to) || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    const m = this.dataSource.manager;
    const { tz } = await this.branch(m, ctx, branchId);
    const start = localToInstant(from, '00:00', tz);
    const end = localToInstant(addDays(to, 1), '00:00', tz);
    const rows = await m.find(AttendanceEntryEntity, { where: { tenantId: ctx.tenantId, branchId, clockInAt: Between(start, new Date(end.getTime() - 1)) }, order: { clockInAt: 'ASC' } });
    const open = await m.find(AttendanceEntryEntity, { where: { tenantId: ctx.tenantId, branchId, clockOutAt: IsNull(), voidedAt: IsNull() } });
    const staff = await m.find(StaffMemberEntity, { where: { tenantId: ctx.tenantId } });
    const name = new Map(staff.map((s) => [s.id, s.displayName]));
    const totals = new Map<string, { staffMemberId: string; name: string; minutes: number; entries: number; open: number }>();
    const entries = rows.map((e) => {
      const minutes = e.clockOutAt && !e.voidedAt ? minutesBetween(e.clockInAt, e.clockOutAt) : null;
      if (!e.voidedAt) {
        const t = totals.get(e.staffMemberId) ?? { staffMemberId: e.staffMemberId, name: name.get(e.staffMemberId) ?? '?', minutes: 0, entries: 0, open: 0 };
        t.entries += 1;
        if (minutes === null) t.open += 1;
        else t.minutes += minutes;
        totals.set(e.staffMemberId, t);
      }
      return {
        id: e.id,
        staffMemberId: e.staffMemberId,
        name: name.get(e.staffMemberId) ?? '?',
        date: localDateOf(e.clockInAt, tz),
        clockInAt: e.clockInAt.toISOString(),
        clockOutAt: e.clockOutAt?.toISOString() ?? null,
        minutes,
        source: e.source,
        corrected: !!e.correctedBy,
        correctionReason: e.correctionReason,
        voided: !!e.voidedAt,
      };
    });
    return {
      from,
      to,
      timeZone: tz,
      entries,
      totals: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name)),
      onShiftNow: open.map((e) => ({ id: e.id, staffMemberId: e.staffMemberId, name: name.get(e.staffMemberId) ?? '?', clockInAt: e.clockInAt.toISOString() })),
    };
  }

  private times(clockInAt: string, clockOutAt: string | null | undefined) {
    const inAt = new Date(clockInAt);
    const outAt = clockOutAt ? new Date(clockOutAt) : null;
    if (Number.isNaN(inAt.getTime()) || (outAt && Number.isNaN(outAt.getTime()))) throw new BadRequestException('Times must be ISO dates');
    if (outAt && (outAt <= inAt || outAt.getTime() - inAt.getTime() > MAX_SHIFT_MS)) throw new BadRequestException('Clock out must be after clock in, within 24 hours');
    if (inAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Clock in cannot be in the future');
    return { inAt, outAt };
  }

  private reason(r: string | undefined) {
    const t = r?.trim();
    if (!t) throw new BadRequestException('Say why (kept with the change)');
    return t.slice(0, 300);
  }

  /** A manager adds time someone forgot to clock. */
  async addEntry(ctx: TenantContext, branchId: string, input: { staffMemberId: string; clockInAt: string; clockOutAt?: string | null; reason?: string }) {
    const reason = this.reason(input.reason);
    const { inAt, outAt } = this.times(input.clockInAt, input.clockOutAt);
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      const staff = (await this.staffFor(m, ctx.tenantId, branchId)).find((s) => s.id === input.staffMemberId);
      if (!staff) throw new BadRequestException('Unknown staff member for this branch');
      const e = await m.save(m.create(AttendanceEntryEntity, { tenantId: ctx.tenantId, branchId, staffMemberId: staff.id, terminalId: null, posEntryId: null, source: 'MANUAL', clockInAt: inAt, clockOutAt: outAt, version: 1, correctedBy: ctx.userId, correctionReason: reason, voidedAt: null }));
      await this.audit.record(ctx, { action: 'attendance.add', entityType: 'attendance_entry', entityId: e.id, detail: { staffMemberId: staff.id, clockInAt: inAt.toISOString(), clockOutAt: outAt?.toISOString() ?? null, reason } }, m);
      return { id: e.id };
    });
  }

  /** A manager corrects the times; the old times go to the audit log. */
  async correct(ctx: TenantContext, id: string, input: { clockInAt: string; clockOutAt?: string | null; reason?: string }) {
    const reason = this.reason(input.reason);
    const { inAt, outAt } = this.times(input.clockInAt, input.clockOutAt);
    return this.dataSource.transaction(async (m) => {
      const e = await m.findOne(AttendanceEntryEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Entry not found');
      assertBranchAccess(ctx, e.branchId);
      if (e.voidedAt) throw new ConflictException('This entry was removed');
      const before = { clockInAt: e.clockInAt.toISOString(), clockOutAt: e.clockOutAt?.toISOString() ?? null };
      Object.assign(e, { clockInAt: inAt, clockOutAt: outAt, correctedBy: ctx.userId, correctionReason: reason, version: e.version + 1 });
      await m.save(e);
      await this.audit.record(ctx, { action: 'attendance.correct', entityType: 'attendance_entry', entityId: e.id, detail: { before, after: { clockInAt: inAt.toISOString(), clockOutAt: outAt?.toISOString() ?? null }, reason } }, m);
      return { id: e.id };
    });
  }

  async voidEntry(ctx: TenantContext, id: string, reasonText?: string) {
    const reason = this.reason(reasonText);
    await this.dataSource.transaction(async (m) => {
      const e = await m.findOne(AttendanceEntryEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Entry not found');
      assertBranchAccess(ctx, e.branchId);
      if (e.voidedAt) return;
      Object.assign(e, { voidedAt: new Date(), correctedBy: ctx.userId, correctionReason: reason, version: e.version + 1 });
      await m.save(e);
      await this.audit.record(ctx, { action: 'attendance.void', entityType: 'attendance_entry', entityId: e.id, detail: { reason } }, m);
    });
  }

  // ---------- rosters ----------

  private weekStart(date: string) {
    if (!isLocalDate(date)) throw new BadRequestException('week as YYYY-MM-DD');
    const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    return addDays(date, -((day + 6) % 7)); // back to Monday
  }

  /** A week's roster (Monday first), with planned and actual hours per person. */
  async week(ctx: TenantContext, branchId: string, anyDay: string) {
    const monday = this.weekStart(anyDay);
    const sunday = addDays(monday, 6);
    const m = this.dataSource.manager;
    await this.branch(m, ctx, branchId);
    const staff = await this.staffFor(m, ctx.tenantId, branchId);
    const shifts = await m.find(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(monday, sunday) }, order: { date: 'ASC', startTime: 'ASC' } });
    const actual = await this.attendance(ctx, branchId, monday, sunday);
    const planned = new Map<string, number>();
    for (const s of shifts) planned.set(s.staffMemberId, (planned.get(s.staffMemberId) ?? 0) + plannedMinutes(s.startTime, s.endTime, s.breakMinutes));
    const worked = new Map(actual.totals.map((t) => [t.staffMemberId, t.minutes]));
    return {
      weekStart: monday,
      days: Array.from({ length: 7 }, (_, i) => addDays(monday, i)),
      published: shifts.length > 0 && shifts.every((s) => s.publishedAt),
      staff: staff.map((s) => ({ id: s.id, name: s.displayName, role: s.role, plannedMinutes: planned.get(s.id) ?? 0, workedMinutes: worked.get(s.id) ?? 0 })),
      shifts: shifts.map((s) => ({ id: s.id, staffMemberId: s.staffMemberId, date: s.date, startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, note: s.note, published: !!s.publishedAt, minutes: plannedMinutes(s.startTime, s.endTime, s.breakMinutes) })),
    };
  }

  async saveShift(ctx: TenantContext, branchId: string, id: string | null, input: { staffMemberId: string; date: string; startTime: string; endTime: string; breakMinutes?: number; note?: string | null }) {
    if (!isLocalDate(input.date) || !isLocalTime(input.startTime) || !isLocalTime(input.endTime) || input.startTime === input.endTime) throw new BadRequestException('Date YYYY-MM-DD, start and end HH:MM and different');
    const breakMinutes = input.breakMinutes ?? 0;
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= plannedMinutes(input.startTime, input.endTime, 0)) throw new BadRequestException('The break must be shorter than the shift');
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      if (!(await this.staffFor(m, ctx.tenantId, branchId)).some((s) => s.id === input.staffMemberId)) throw new BadRequestException('Unknown staff member for this branch');
      const existing = id ? await m.findOne(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, id } }) : null;
      if (id && !existing) throw new NotFoundException('Shift not found');
      // Two shifts for one person must not overlap on the same day.
      const sameDay = await m.find(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, staffMemberId: input.staffMemberId, date: input.date } });
      const toRange = (s: { startTime: string; endTime: string }) => {
        const a = minutesOf(s.startTime);
        let b = minutesOf(s.endTime);
        if (b <= a) b += 24 * 60;
        return [a, b] as const;
      };
      const [a1, b1] = toRange(input);
      const clash = sameDay.find((s) => s.id !== id && (([a2, b2]) => a1 < b2 && a2 < b1)(toRange(s)));
      if (clash) throw new ConflictException(`Overlaps the ${clash.startTime}–${clash.endTime} shift`);
      const s = await m.save(
        m.create(RosterShiftEntity, {
          ...(existing ?? { tenantId: ctx.tenantId, branchId }),
          staffMemberId: input.staffMemberId,
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
          breakMinutes,
          note: input.note?.trim().slice(0, 120) || null,
          // A change to a published shift is published with it, so staff see it.
          publishedAt: existing?.publishedAt ? new Date() : null,
        }),
      );
      await this.audit.record(ctx, { action: id ? 'roster.shift.update' : 'roster.shift.create', entityType: 'roster_shift', entityId: s.id, detail: { staffMemberId: s.staffMemberId, date: s.date, startTime: s.startTime, endTime: s.endTime } }, m);
      return { id: s.id };
    });
  }

  async deleteShift(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const s = await m.findOne(RosterShiftEntity, { where: { tenantId: ctx.tenantId, id } });
      if (!s) throw new NotFoundException('Shift not found');
      assertBranchAccess(ctx, s.branchId);
      await m.delete(RosterShiftEntity, { id: s.id, tenantId: ctx.tenantId });
      await this.audit.record(ctx, { action: 'roster.shift.delete', entityType: 'roster_shift', entityId: s.id, detail: { staffMemberId: s.staffMemberId, date: s.date, startTime: s.startTime, endTime: s.endTime } }, m);
    });
  }

  async publish(ctx: TenantContext, branchId: string, anyDay: string) {
    const monday = this.weekStart(anyDay);
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      const r = await m.update(RosterShiftEntity, { tenantId: ctx.tenantId, branchId, date: Between(monday, addDays(monday, 6)), publishedAt: IsNull() }, { publishedAt: new Date() });
      await this.audit.record(ctx, { action: 'roster.publish', entityType: 'branch', entityId: branchId, detail: { weekStart: monday, shifts: r.affected ?? 0 } }, m);
      return { published: r.affected ?? 0 };
    });
  }

  /** Copies last week's shifts into an empty week, as drafts. */
  async copyWeek(ctx: TenantContext, branchId: string, fromDay: string, toDay: string) {
    const from = this.weekStart(fromDay);
    const to = this.weekStart(toDay);
    if (from === to) throw new BadRequestException('Choose two different weeks');
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      if (await m.exists(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(to, addDays(to, 6)) } })) throw new ConflictException('That week already has shifts');
      const staffIds = new Set((await this.staffFor(m, ctx.tenantId, branchId)).map((s) => s.id));
      const source = await m.find(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(from, addDays(from, 6)) } });
      const offset = (Date.parse(to) - Date.parse(from)) / 86_400_000;
      const copies = source.filter((s) => staffIds.has(s.staffMemberId)).map((s) => m.create(RosterShiftEntity, { tenantId: ctx.tenantId, branchId, staffMemberId: s.staffMemberId, date: addDays(s.date, offset), startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, note: s.note, publishedAt: null }));
      if (copies.length) await m.save(copies);
      await this.audit.record(ctx, { action: 'roster.copy', entityType: 'branch', entityId: branchId, detail: { from, to, shifts: copies.length } }, m);
      return { copied: copies.length };
    });
  }

  // ---------- leave ----------

  private leaveView(l: LeaveRequestEntity, name: Map<string, string>) {
    return {
      id: l.id,
      staffMemberId: l.staffMemberId,
      name: name.get(l.staffMemberId) ?? '?',
      kind: l.kind,
      fromDate: l.fromDate,
      toDate: l.toDate,
      days: l.days,
      reason: l.reason,
      status: l.status,
      decisionNote: l.decisionNote,
      decidedBy: l.decidedBy ? (name.get(l.decidedBy) ?? 'Manager') : null,
      decidedAt: l.decidedAt?.toISOString() ?? null,
      createdAt: l.createdAt.toISOString(),
    };
  }

  /** Leave that touches the given dates (or, without dates, everything still waiting and the next 60 days). */
  async leave(ctx: TenantContext, branchId: string, from?: string, to?: string) {
    const m = this.dataSource.manager;
    const { tz } = await this.branch(m, ctx, branchId);
    const today = localDateOf(new Date(), tz);
    const a = from && isLocalDate(from) ? from : addDays(today, -30);
    const b = to && isLocalDate(to) ? to : addDays(today, 60);
    if (a > b) throw new BadRequestException('from must be before to');
    const rows = await m.find(LeaveRequestEntity, { where: [
      { tenantId: ctx.tenantId, branchId, fromDate: LessThanOrEqual(b), toDate: MoreThanOrEqual(a) },
      { tenantId: ctx.tenantId, branchId, status: 'PENDING' },
    ], order: { fromDate: 'ASC' }, take: 500 });
    const staff = await m.find(StaffMemberEntity, { where: { tenantId: ctx.tenantId } });
    const name = new Map(staff.map((x) => [x.id, x.displayName]));
    const seen = new Set<string>();
    const list = rows.filter((r) => !seen.has(r.id) && seen.add(r.id));
    return { from: a, to: b, requests: list.map((l) => this.leaveView(l, name)), pending: list.filter((l) => l.status === 'PENDING').length };
  }

  /** A manager records time off asked for by a staff member (staff have no back-office sign-in). */
  async requestLeave(ctx: TenantContext, branchId: string, input: { staffMemberId: string; kind: LeaveKind; fromDate: string; toDate: string; days?: number; reason?: string | null }) {
    if (!isLocalDate(input.fromDate) || !isLocalDate(input.toDate) || input.toDate < input.fromDate) throw new BadRequestException('The leave must end on or after the day it starts');
    const span = (Date.parse(input.toDate) - Date.parse(input.fromDate)) / 86_400_000 + 1;
    if (span > 366) throw new BadRequestException('Leave can be at most a year');
    const days = input.days ?? span;
    if (!(days > 0) || days > span || Math.round(days * 2) !== days * 2) throw new BadRequestException(`Days off must be between 0.5 and ${span}, in half days`);
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      const staff = (await this.staffFor(m, ctx.tenantId, branchId)).find((x) => x.id === input.staffMemberId);
      if (!staff) throw new BadRequestException('Choose someone who works at this branch');
      const clash = await m.findOne(LeaveRequestEntity, { where: { tenantId: ctx.tenantId, staffMemberId: staff.id, status: In(['PENDING', 'APPROVED']), fromDate: LessThanOrEqual(input.toDate), toDate: MoreThanOrEqual(input.fromDate) } });
      if (clash) throw new ConflictException(`${staff.displayName} already has leave from ${clash.fromDate} to ${clash.toDate}`);
      const l = await m.save(m.create(LeaveRequestEntity, { tenantId: ctx.tenantId, branchId, staffMemberId: staff.id, kind: input.kind, fromDate: input.fromDate, toDate: input.toDate, days, reason: input.reason?.trim() || null, status: 'PENDING', requestedBy: ctx.staffMemberId ?? null, decidedBy: null, decidedAt: null, decisionNote: null }));
      await this.audit.record(ctx, { action: 'leave.request', entityType: 'leave_request', entityId: l.id, detail: { staffMemberId: staff.id, kind: l.kind, fromDate: l.fromDate, toDate: l.toDate, days } }, m);
      return { id: l.id };
    });
  }

  /** Approve or reject a waiting request, or cancel one (with a reason) that is waiting or approved. */
  async decideLeave(ctx: TenantContext, id: string, status: Exclude<LeaveStatus, 'PENDING'>, note?: string | null) {
    const text = note?.trim() || null;
    if ((status === 'REJECTED' || status === 'CANCELLED') && !text) throw new BadRequestException('Say why, so the staff member knows');
    return this.dataSource.transaction(async (m) => {
      const l = await m.findOne(LeaveRequestEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!l) throw new NotFoundException('Leave request not found');
      assertBranchAccess(ctx, l.branchId);
      const allowed = status === 'CANCELLED' ? ['PENDING', 'APPROVED'] : ['PENDING'];
      if (!allowed.includes(l.status)) throw new ConflictException(`This request is already ${l.status.toLowerCase()}`);
      const before = l.status;
      l.status = status;
      l.decidedBy = ctx.staffMemberId ?? null;
      l.decidedAt = new Date();
      l.decisionNote = text;
      await m.save(l);
      await this.audit.record(ctx, { action: `leave.${status.toLowerCase()}`, entityType: 'leave_request', entityId: l.id, detail: { before, note: text } }, m);
      return { ok: true };
    });
  }

  // ---------- payroll export ----------

  /**
   * Per person, for a pay period: planned hours (published roster), hours
   * clocked (voided entries left out, open ones counted as missing), and
   * approved leave days by kind. DineFlow does not work out pay; this is
   * the input for the payroll the restaurant already runs.
   */
  async payroll(ctx: TenantContext, branchId: string, from: string, to: string) {
    if (!isLocalDate(from) || !isLocalDate(to) || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 62) throw new BadRequestException('A pay period can be at most 62 days');
    const m = this.dataSource.manager;
    const { tz } = await this.branch(m, ctx, branchId);
    const att = await this.attendance(ctx, branchId, from, to);
    const shifts = await m.find(RosterShiftEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(from, to) } });
    const leave = await m.find(LeaveRequestEntity, { where: { tenantId: ctx.tenantId, branchId, status: 'APPROVED', fromDate: LessThanOrEqual(to), toDate: MoreThanOrEqual(from) } });
    const staff = await m.find(StaffMemberEntity, { where: { tenantId: ctx.tenantId } });
    const policy = await this.policy(ctx);
    const meals = await m.find(StaffMealEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(from, to) } });
    const perDay = new Map<string, Map<string, number>>();
    type Row = { staffMemberId: string; name: string; plannedMinutes: number; workedMinutes: number; shiftsPlanned: number; daysWorked: Set<string>; openEntries: number; leave: Record<LeaveKind, number>; mealsMinor: number };
    const rows = new Map<string, Row>();
    const row = (id: string) => {
      let r = rows.get(id);
      if (!r) {
        r = { staffMemberId: id, name: staff.find((s) => s.id === id)?.displayName ?? '?', plannedMinutes: 0, workedMinutes: 0, shiftsPlanned: 0, daysWorked: new Set(), openEntries: 0, leave: { ANNUAL: 0, CASUAL: 0, SICK: 0, UNPAID: 0, OTHER: 0 }, mealsMinor: 0 };
        rows.set(id, r);
      }
      return r;
    };
    for (const s of shifts) {
      if (!s.publishedAt) continue;
      const r = row(s.staffMemberId);
      r.plannedMinutes += plannedMinutes(s.startTime, s.endTime, s.breakMinutes);
      r.shiftsPlanned += 1;
    }
    for (const e of att.entries) {
      if (e.voided) continue;
      const r = row(e.staffMemberId);
      if (e.minutes === null) r.openEntries += 1;
      else {
        r.workedMinutes += e.minutes;
        const days = perDay.get(e.staffMemberId) ?? new Map<string, number>();
        days.set(e.date, (days.get(e.date) ?? 0) + e.minutes);
        perDay.set(e.staffMemberId, days);
      }
      r.daysWorked.add(e.date);
    }
    for (const meal of meals) row(meal.staffMemberId).mealsMinor += meal.valueMinor;
    for (const l of leave) {
      // Only the part of the leave inside the period counts, in proportion.
      const span = (Date.parse(l.toDate) - Date.parse(l.fromDate)) / 86_400_000 + 1;
      const a = l.fromDate > from ? l.fromDate : from;
      const b = l.toDate < to ? l.toDate : to;
      const inside = (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1;
      row(l.staffMemberId).leave[l.kind] += Math.round((l.days * inside * 2) / span) / 2;
    }
    const list = [...rows.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => {
        const allowanceMinor = r.daysWorked.size * policy.mealAllowancePerDayMinor;
        return {
          staffMemberId: r.staffMemberId,
          name: r.name,
          shiftsPlanned: r.shiftsPlanned,
          plannedMinutes: r.plannedMinutes,
          workedMinutes: r.workedMinutes,
          differenceMinutes: r.workedMinutes - r.plannedMinutes,
          overtimeMinutes: overtimeMinutes(perDay.get(r.staffMemberId) ?? new Map(), policy.dailyOvertimeAfterMinutes, policy.weeklyOvertimeAfterMinutes),
          daysWorked: r.daysWorked.size,
          openEntries: r.openEntries,
          leave: r.leave,
          mealsMinor: r.mealsMinor,
          mealAllowanceMinor: allowanceMinor,
          mealsOverAllowanceMinor: Math.max(0, r.mealsMinor - allowanceMinor),
        };
      });
    return { from, to, timeZone: tz, policy, rows: list };
  }

  async payrollCsv(ctx: TenantContext, branchId: string, from: string, to: string): Promise<string> {
    const p = await this.payroll(ctx, branchId, from, to);
    const h = (min: number) => (min / 60).toFixed(2);
    const money = (minor: number) => (minor / 100).toFixed(2);
    const head = ['Staff', 'Period from', 'Period to', 'Shifts planned', 'Hours planned', 'Hours clocked', 'Difference (hours)', 'Overtime (hours)', 'Days worked', 'Shifts not clocked out', 'Annual leave days', 'Casual leave days', 'Sick leave days', 'Unpaid leave days', 'Other leave days', 'Staff meals', 'Meal allowance', 'Meals over allowance'];
    const lines = p.rows.map((r) => [r.name, p.from, p.to, r.shiftsPlanned, h(r.plannedMinutes), h(r.workedMinutes), h(r.differenceMinutes), h(r.overtimeMinutes), r.daysWorked, r.openEntries, r.leave.ANNUAL, r.leave.CASUAL, r.leave.SICK, r.leave.UNPAID, r.leave.OTHER, money(r.mealsMinor), money(r.mealAllowanceMinor), money(r.mealsOverAllowanceMinor)]);
    // Names and dates are guarded against spreadsheet formulas; the numbers we made are written as they are, so sums work.
    const body = lines.map((l) => l.map((v, i) => (i >= 3 ? String(v) : csvCell(v))).join(','));
    return [head.map(csvCell).join(','), ...body].join('\r\n') + '\r\n';
  }

  // ---------- overtime and staff meal rules ----------

  async policy(ctx: TenantContext) {
    const p = await this.dataSource.getRepository(StaffPolicyEntity).findOneBy({ tenantId: ctx.tenantId });
    return { dailyOvertimeAfterMinutes: p?.dailyOvertimeAfterMinutes ?? null, weeklyOvertimeAfterMinutes: p?.weeklyOvertimeAfterMinutes ?? null, mealAllowancePerDayMinor: p?.mealAllowancePerDayMinor ?? 0 };
  }

  async setPolicy(ctx: TenantContext, input: { dailyOvertimeAfterMinutes: number | null; weeklyOvertimeAfterMinutes: number | null; mealAllowancePerDayMinor: number }) {
    if (input.dailyOvertimeAfterMinutes !== null && (input.dailyOvertimeAfterMinutes < 60 || input.dailyOvertimeAfterMinutes > 24 * 60)) throw new BadRequestException('Daily limit: 1 to 24 hours');
    if (input.weeklyOvertimeAfterMinutes !== null && (input.weeklyOvertimeAfterMinutes < 60 || input.weeklyOvertimeAfterMinutes > 7 * 24 * 60)) throw new BadRequestException('Weekly limit: 1 to 168 hours');
    const before = await this.policy(ctx);
    await this.dataSource.transaction(async (m) => {
      await m.query(
        `INSERT INTO staff_policy (id, "tenantId", "dailyOvertimeAfterMinutes", "weeklyOvertimeAfterMinutes", "mealAllowancePerDayMinor") VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ("tenantId") DO UPDATE SET "dailyOvertimeAfterMinutes" = $3, "weeklyOvertimeAfterMinutes" = $4, "mealAllowancePerDayMinor" = $5, "updatedAt" = now()`,
        [generateShortId(), ctx.tenantId, input.dailyOvertimeAfterMinutes, input.weeklyOvertimeAfterMinutes, input.mealAllowancePerDayMinor],
      );
      await this.audit.record(ctx, { action: 'staff.policy', entityType: 'staff_policy', entityId: ctx.tenantId, detail: { before, after: input } }, m);
    });
    return this.policy(ctx);
  }

  // ---------- staff meals ----------

  async meals(ctx: TenantContext, branchId: string, from: string, to: string) {
    if (!isLocalDate(from) || !isLocalDate(to) || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    const m = this.dataSource.manager;
    await this.branch(m, ctx, branchId);
    const rows = await m.find(StaffMealEntity, { where: { tenantId: ctx.tenantId, branchId, date: Between(from, to) }, order: { date: 'DESC', createdAt: 'DESC' } });
    const reversed = new Set(rows.map((r) => r.reversalOf).filter((x): x is string => !!x));
    const staff = await m.find(StaffMemberEntity, { where: { tenantId: ctx.tenantId } });
    const name = new Map(staff.map((s) => [s.id, s.displayName]));
    return rows.map((r) => ({ id: r.id, staffMemberId: r.staffMemberId, name: name.get(r.staffMemberId) ?? '?', date: r.date, valueMinor: r.valueMinor, note: r.note, reversalOf: r.reversalOf, reversed: reversed.has(r.id) }));
  }

  async addMeal(ctx: TenantContext, branchId: string, input: { staffMemberId: string; date: string; valueMinor: number; note?: string | null }) {
    if (!isLocalDate(input.date)) throw new BadRequestException('date as YYYY-MM-DD');
    if (!Number.isInteger(input.valueMinor) || input.valueMinor <= 0) throw new BadRequestException('Value must be more than 0');
    return this.dataSource.transaction(async (m) => {
      const { tz } = await this.branch(m, ctx, branchId);
      if (input.date > localDateOf(new Date(), tz)) throw new BadRequestException('A staff meal cannot be in the future');
      const staff = (await this.staffFor(m, ctx.tenantId, branchId)).find((s) => s.id === input.staffMemberId);
      if (!staff) throw new NotFoundException('Staff member not found at this branch');
      const row = await m.save(m.create(StaffMealEntity, { tenantId: ctx.tenantId, branchId, staffMemberId: staff.id, date: input.date, valueMinor: input.valueMinor, note: input.note?.trim().slice(0, 200) || null, reversalOf: null, recordedBy: ctx.userId }));
      await this.audit.record(ctx, { action: 'staff_meal.add', entityType: 'staff_meal', entityId: row.id, detail: { staffMemberId: staff.id, date: input.date, valueMinor: input.valueMinor } }, m);
      return { id: row.id };
    });
  }

  /** Puts a wrong staff meal right with a reversing row; the original stays. */
  async reverseMeal(ctx: TenantContext, id: string, reasonText?: string) {
    const reason = this.reason(reasonText);
    return this.dataSource.transaction(async (m) => {
      const meal = await m.findOne(StaffMealEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!meal || meal.reversalOf) throw new NotFoundException('Staff meal not found');
      await this.branch(m, ctx, meal.branchId);
      if (await m.exists(StaffMealEntity, { where: { tenantId: ctx.tenantId, reversalOf: meal.id } })) throw new ConflictException('Already reversed');
      const row = await m.save(m.create(StaffMealEntity, { tenantId: ctx.tenantId, branchId: meal.branchId, staffMemberId: meal.staffMemberId, date: meal.date, valueMinor: -meal.valueMinor, note: reason, reversalOf: meal.id, recordedBy: ctx.userId }));
      await this.audit.record(ctx, { action: 'staff_meal.reverse', entityType: 'staff_meal', entityId: meal.id, detail: { reversalId: row.id, reason } }, m);
      return { id: row.id };
    });
  }
}
