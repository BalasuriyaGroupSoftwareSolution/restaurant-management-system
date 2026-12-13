import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { FeatureKey } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { randomCode } from '../promotions/coupons.service.js';
import { DiningTableEntity } from '../tables/tables.entities.js';
import { ReservationEntity, ReservationSettingsEntity, WaitlistEntryEntity, type DepositStatus, type ReservationStatus } from './reservations.entities.js';
import { isLocalDate, isLocalTime, localDateOf, localTimeOf, localToInstant, minutesOf, timeOfMinutes } from './zoned-time.js';

const ACTIVE: ReservationStatus[] = ['BOOKED', 'SEATED'];
const MINUTE = 60_000;

/** Status changes staff can make, from each status. */
const NEXT: Record<ReservationStatus, ReservationStatus[]> = {
  BOOKED: ['SEATED', 'CANCELLED', 'NO_SHOW'],
  SEATED: ['COMPLETED', 'BOOKED'],
  COMPLETED: [],
  CANCELLED: ['BOOKED'],
  NO_SHOW: ['BOOKED'],
};

export interface ReservationInput {
  date?: string;
  time?: string;
  partySize?: number;
  guestName?: string;
  guestPhone?: string;
  durationMinutes?: number;
  tableIds?: string[];
  note?: string | null;
  depositMinor?: number;
  depositStatus?: DepositStatus;
}

export interface SettingsInput {
  onlineEnabled?: boolean;
  slotMinutes?: number;
  durationMinutes?: number;
  firstTime?: string;
  lastTime?: string;
  maxPartySize?: number;
  horizonDays?: number;
  minNoticeMinutes?: number;
  guestNote?: string | null;
}

const DEFAULTS = { onlineEnabled: false, slotMinutes: 30, durationMinutes: 90, firstTime: '11:00', lastTime: '21:00', maxPartySize: 8, horizonDays: 60, minNoticeMinutes: 60, guestNote: null as string | null };

const phoneOf = (s: string) => s.replace(/[^\d+]/g, '');
const endOf = (r: { startsAt: Date; durationMinutes: number }) => r.startsAt.getTime() + r.durationMinutes * MINUTE;
const overlaps = (a: { startsAt: Date; durationMinutes: number }, start: number, end: number) => a.startsAt.getTime() < end && endOf(a) > start;

/**
 * Table bookings and the waiting list (reservations module). Staff book in
 * the Cloud; guests book on the public page when the branch allows it. A
 * table cannot hold two bookings at once.
 */
@Injectable()
export class ReservationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  // ---------- helpers ----------

  private async place(tenantId: string, branchId: string, m: EntityManager = this.dataSource.manager) {
    const branch = await m.findOne(BranchEntity, { where: { tenantId, id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    const tenant = await m.findOneOrFail(TenantEntity, { where: { id: tenantId } });
    return { branch, tenant, tz: branch.timeZone ?? tenant.timeZone };
  }

  private async settingsOf(tenantId: string, branchId: string, m: EntityManager = this.dataSource.manager) {
    const row = await m.findOne(ReservationSettingsEntity, { where: { tenantId, branchId } });
    return row ? { onlineEnabled: row.onlineEnabled, slotMinutes: row.slotMinutes, durationMinutes: row.durationMinutes, firstTime: row.firstTime, lastTime: row.lastTime, maxPartySize: row.maxPartySize, horizonDays: row.horizonDays, minNoticeMinutes: row.minNoticeMinutes, guestNote: row.guestNote } : { ...DEFAULTS };
  }

  private tables(tenantId: string, branchId: string, m: EntityManager = this.dataSource.manager) {
    return m.find(DiningTableEntity, { where: { tenantId, branchId, archivedAt: IsNull() }, order: { seats: 'ASC', label: 'ASC' } });
  }

  /** Active bookings at the branch that overlap [start, end). */
  private activeBetween(m: EntityManager, tenantId: string, branchId: string, start: number, end: number) {
    return m
      .createQueryBuilder(ReservationEntity, 'r')
      .where('r.tenantId = :tenantId AND r.branchId = :branchId AND r.status IN (:...active)', { tenantId, branchId, active: ACTIVE })
      .andWhere('r.startsAt < :end', { end: new Date(end) })
      .andWhere(`r.startsAt + (r.durationMinutes * interval '1 minute') > :start`, { start: new Date(start) })
      .getMany();
  }

  private async assertTablesFree(m: EntityManager, r: { tenantId: string; branchId: string; id?: string; tableIds: string[]; startsAt: Date; durationMinutes: number }) {
    if (!r.tableIds.length) return;
    const start = r.startsAt.getTime();
    const clash = (await this.activeBetween(m, r.tenantId, r.branchId, start, endOf(r))).find((x) => x.id !== r.id && x.tableIds.some((t) => r.tableIds.includes(t)));
    if (clash) throw new ConflictException(`That table is booked then (${clash.guestName}, ref ${clash.reference})`);
  }

  private async newReference(m: EntityManager, tenantId: string) {
    for (let i = 0; i < 8; i++) {
      const reference = randomCode(null, 6);
      if (!(await m.exists(ReservationEntity, { where: { tenantId, reference } }))) return reference;
    }
    throw new ConflictException('Could not make a booking reference; try again');
  }

  private view(r: ReservationEntity, tz: string, labels: Map<string, string>) {
    return {
      id: r.id,
      reference: r.reference,
      guestName: r.guestName,
      guestPhone: r.guestPhone,
      partySize: r.partySize,
      startsAt: r.startsAt.toISOString(),
      date: localDateOf(r.startsAt, tz),
      time: localTimeOf(r.startsAt, tz),
      durationMinutes: r.durationMinutes,
      tableIds: r.tableIds,
      tables: r.tableIds.map((t) => labels.get(t) ?? '?'),
      status: r.status,
      source: r.source,
      note: r.note,
      depositMinor: r.depositMinor,
      depositStatus: r.depositStatus,
      seatedAt: r.seatedAt?.toISOString() ?? null,
      cancelReason: r.cancelReason,
    };
  }

  private async labels(tenantId: string, branchId: string, m: EntityManager = this.dataSource.manager) {
    const all = await m.find(DiningTableEntity, { where: { tenantId, branchId } });
    return new Map(all.map((t) => [t.id, t.label]));
  }

  private clean(input: ReservationInput, current: ReservationEntity | null, tz: string, defaults: { durationMinutes: number }) {
    const date = input.date ?? (current ? localDateOf(current.startsAt, tz) : undefined);
    const time = input.time ?? (current ? localTimeOf(current.startsAt, tz) : undefined);
    if (!isLocalDate(date)) throw new BadRequestException('Date as YYYY-MM-DD');
    if (!isLocalTime(time)) throw new BadRequestException('Time as HH:MM');
    const partySize = input.partySize ?? current?.partySize;
    if (!Number.isInteger(partySize) || partySize! < 1 || partySize! > 500) throw new BadRequestException('Guests: 1 to 500');
    const guestName = (input.guestName ?? current?.guestName ?? '').trim();
    if (!guestName || guestName.length > 120) throw new BadRequestException('Give the guest name');
    const guestPhone = phoneOf(input.guestPhone ?? current?.guestPhone ?? '');
    if (guestPhone.replace('+', '').length < 7 || guestPhone.length > 30) throw new BadRequestException('Give a phone number for the booking');
    const durationMinutes = input.durationMinutes ?? current?.durationMinutes ?? defaults.durationMinutes;
    if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 720) throw new BadRequestException('Length: 15 to 720 minutes');
    const depositMinor = input.depositMinor ?? current?.depositMinor ?? 0;
    if (!Number.isInteger(depositMinor) || depositMinor < 0) throw new BadRequestException('Deposit must be zero or more');
    const depositStatus = input.depositStatus ?? current?.depositStatus ?? (depositMinor > 0 ? 'PAID' : 'NONE');
    if (!['NONE', 'PAID', 'REFUNDED', 'KEPT'].includes(depositStatus)) throw new BadRequestException('Deposit status: NONE, PAID, REFUNDED or KEPT');
    const note = input.note === undefined ? (current?.note ?? null) : input.note?.trim() || null;
    if (note && note.length > 500) throw new BadRequestException('Note: up to 500 characters');
    return { startsAt: localToInstant(date, time, tz), partySize: partySize!, guestName, guestPhone, durationMinutes, depositMinor, depositStatus, note };
  }

  private async cleanTables(m: EntityManager, tenantId: string, branchId: string, ids: string[] | undefined, current: string[]) {
    if (ids === undefined) return current;
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const found = await m.find(DiningTableEntity, { where: { tenantId, branchId, id: In(unique), archivedAt: IsNull() } });
    if (found.length !== unique.length) throw new BadRequestException('A table is not at this branch');
    return unique;
  }

  // ---------- staff ----------

  /** The branch's rules, and the path of its public booking page on the website. */
  async settings(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const { tenant, branch } = await this.place(ctx.tenantId, branchId);
    return { ...(await this.settingsOf(ctx.tenantId, branchId)), bookingPath: `book/${tenant.slug}/${branch.code.toLowerCase()}` };
  }

  async saveSettings(ctx: TenantContext, branchId: string, input: SettingsInput) {
    assertBranchAccess(ctx, branchId);
    const next = { ...(await this.settingsOf(ctx.tenantId, branchId)), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as typeof DEFAULTS;
    if (![15, 30, 60].includes(next.slotMinutes)) throw new BadRequestException('Booking times every 15, 30 or 60 minutes');
    if (!isLocalTime(next.firstTime) || !isLocalTime(next.lastTime) || minutesOf(next.lastTime) < minutesOf(next.firstTime)) throw new BadRequestException('First and last booking times as HH:MM, first before last');
    next.guestNote = next.guestNote?.trim() || null;
    await this.dataSource.transaction(async (m) => {
      await this.place(ctx.tenantId, branchId, m);
      const row = (await m.findOne(ReservationSettingsEntity, { where: { tenantId: ctx.tenantId, branchId } })) ?? m.create(ReservationSettingsEntity, { tenantId: ctx.tenantId, branchId });
      Object.assign(row, next);
      await m.save(row);
      await this.audit.record(ctx, { action: 'reservations.settings', entityType: 'branch', entityId: branchId, detail: next }, m);
    });
    return this.settings(ctx, branchId);
  }

  /** One local day at a branch: bookings in time order, and the waiting list now. */
  async day(ctx: TenantContext, branchId: string, date: string) {
    assertBranchAccess(ctx, branchId);
    if (!isLocalDate(date)) throw new BadRequestException('Date as YYYY-MM-DD');
    const { tz } = await this.place(ctx.tenantId, branchId);
    const from = localToInstant(date, '00:00', tz);
    const to = new Date(from.getTime() + 24 * 60 * MINUTE);
    const rows = await this.dataSource
      .getRepository(ReservationEntity)
      .createQueryBuilder('r')
      .where('r.tenantId = :t AND r.branchId = :b AND r.startsAt >= :from AND r.startsAt < :to', { t: ctx.tenantId, b: branchId, from, to })
      .orderBy('r.startsAt', 'ASC')
      .addOrderBy('r.reference', 'ASC')
      .getMany();
    const labels = await this.labels(ctx.tenantId, branchId);
    const waiting = await this.dataSource.getRepository(WaitlistEntryEntity).find({ where: { tenantId: ctx.tenantId, branchId, status: 'WAITING' }, order: { createdAt: 'ASC' } });
    const reservations = rows.map((r) => this.view(r, tz, labels));
    return {
      date,
      timeZone: tz,
      reservations,
      covers: reservations.filter((r) => r.status !== 'CANCELLED' && r.status !== 'NO_SHOW').reduce((s, r) => s + r.partySize, 0),
      waitlist: waiting.map((w, i) => ({ id: w.id, position: i + 1, guestName: w.guestName, guestPhone: w.guestPhone, partySize: w.partySize, quotedMinutes: w.quotedMinutes, note: w.note, joinedAt: w.createdAt.toISOString() })),
    };
  }

  async create(ctx: TenantContext, branchId: string, input: ReservationInput) {
    assertBranchAccess(ctx, branchId);
    return this.dataSource.transaction(async (m) => {
      const { tz } = await this.place(ctx.tenantId, branchId, m);
      const settings = await this.settingsOf(ctx.tenantId, branchId, m);
      const clean = this.clean(input, null, tz, settings);
      const tableIds = await this.cleanTables(m, ctx.tenantId, branchId, input.tableIds, []);
      await this.assertTablesFree(m, { tenantId: ctx.tenantId, branchId, tableIds, ...clean });
      const r = await m.save(m.create(ReservationEntity, { tenantId: ctx.tenantId, branchId, reference: await this.newReference(m, ctx.tenantId), tableIds, source: 'STAFF', status: 'BOOKED', ...clean }));
      await this.audit.record(ctx, { action: 'reservations.create', entityType: 'reservation', entityId: r.id, detail: { reference: r.reference, startsAt: r.startsAt.toISOString(), partySize: r.partySize, tableIds } }, m);
      return this.view(r, tz, await this.labels(ctx.tenantId, branchId, m));
    });
  }

  private async load(m: EntityManager, ctx: TenantContext, id: string) {
    const r = await m.findOne(ReservationEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
    if (!r) throw new NotFoundException('Booking not found');
    assertBranchAccess(ctx, r.branchId);
    return r;
  }

  async update(ctx: TenantContext, id: string, input: ReservationInput) {
    return this.dataSource.transaction(async (m) => {
      const r = await this.load(m, ctx, id);
      if (r.status === 'COMPLETED') throw new BadRequestException('This booking is finished');
      const { tz } = await this.place(ctx.tenantId, r.branchId, m);
      const clean = this.clean(input, r, tz, r);
      const tableIds = await this.cleanTables(m, ctx.tenantId, r.branchId, input.tableIds, r.tableIds);
      if (ACTIVE.includes(r.status)) await this.assertTablesFree(m, { tenantId: ctx.tenantId, branchId: r.branchId, id: r.id, tableIds, ...clean });
      Object.assign(r, clean, { tableIds });
      await m.save(r);
      await this.audit.record(ctx, { action: 'reservations.update', entityType: 'reservation', entityId: r.id, detail: { ...input } }, m);
      return this.view(r, tz, await this.labels(ctx.tenantId, r.branchId, m));
    });
  }

  async setStatus(ctx: TenantContext, id: string, status: ReservationStatus, reason?: string | null) {
    return this.dataSource.transaction(async (m) => {
      const r = await this.load(m, ctx, id);
      if (!NEXT[r.status].includes(status)) throw new BadRequestException(`A ${r.status.toLowerCase().replace('_', '-')} booking cannot become ${status.toLowerCase().replace('_', '-')}`);
      if (status === 'BOOKED' && r.status !== 'SEATED') await this.assertTablesFree(m, r); // reopening: the table may have gone
      const now = new Date();
      if (status === 'SEATED') r.seatedAt = now;
      if (status === 'BOOKED') {
        r.closedAt = null;
        r.cancelReason = null;
        if (r.status === 'SEATED') r.seatedAt = null;
      }
      if (status === 'COMPLETED' || status === 'CANCELLED' || status === 'NO_SHOW') r.closedAt = now;
      if (status === 'CANCELLED') r.cancelReason = reason?.trim().slice(0, 200) || null;
      const from = r.status;
      r.status = status;
      await m.save(r);
      await this.audit.record(ctx, { action: 'reservations.status', entityType: 'reservation', entityId: r.id, detail: { from, to: status, reason: reason ?? null } }, m);
      const { tz } = await this.place(ctx.tenantId, r.branchId, m);
      return this.view(r, tz, await this.labels(ctx.tenantId, r.branchId, m));
    });
  }

  async addToWaitlist(ctx: TenantContext, branchId: string, input: { guestName: string; guestPhone?: string | null; partySize: number; quotedMinutes?: number | null; note?: string | null }) {
    assertBranchAccess(ctx, branchId);
    const guestName = input.guestName?.trim();
    if (!guestName) throw new BadRequestException('Give the guest name');
    if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 500) throw new BadRequestException('Guests: 1 to 500');
    return this.dataSource.transaction(async (m) => {
      await this.place(ctx.tenantId, branchId, m);
      const w = await m.save(m.create(WaitlistEntryEntity, { tenantId: ctx.tenantId, branchId, guestName, guestPhone: input.guestPhone ? phoneOf(input.guestPhone) : null, partySize: input.partySize, quotedMinutes: input.quotedMinutes ?? null, note: input.note?.trim() || null, status: 'WAITING' }));
      await this.audit.record(ctx, { action: 'reservations.waitlist.add', entityType: 'waitlist_entry', entityId: w.id, detail: { guestName, partySize: w.partySize } }, m);
      return w;
    });
  }

  async closeWaitlist(ctx: TenantContext, id: string, status: 'SEATED' | 'LEFT') {
    return this.dataSource.transaction(async (m) => {
      const w = await m.findOne(WaitlistEntryEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!w) throw new NotFoundException('Not on the waiting list');
      assertBranchAccess(ctx, w.branchId);
      if (w.status !== 'WAITING') throw new BadRequestException('Already off the waiting list');
      w.status = status;
      w.closedAt = new Date();
      await m.save(w);
      await this.audit.record(ctx, { action: 'reservations.waitlist.close', entityType: 'waitlist_entry', entityId: w.id, detail: { status } }, m);
      return w;
    });
  }

  /** What the branch's tills show on the Tables view: bookings in the next 12 hours. */
  async forTill(tenantId: string, branchId: string, now = new Date()) {
    const rows = await this.activeBetween(this.dataSource.manager, tenantId, branchId, now.getTime() - 3 * 60 * MINUTE, now.getTime() + 12 * 60 * MINUTE);
    return rows
      .filter((r) => r.startsAt.getTime() >= now.getTime() - 3 * 60 * MINUTE)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((r) => ({ reference: r.reference, guestName: r.guestName, partySize: r.partySize, startsAt: r.startsAt.toISOString(), durationMinutes: r.durationMinutes, tableIds: r.tableIds, status: r.status }));
  }

  // ---------- public booking page ----------

  private async publicPlace(slug: string, branchCode: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { slug } });
    const branch = tenant ? await this.dataSource.getRepository(BranchEntity).findOne({ where: { tenantId: tenant.id, code: branchCode.toUpperCase() } }) : null;
    const available = tenant && branch && tenant.status !== 'SUSPENDED' && (await this.entitlements.has(tenant.id, FeatureKey.RESERVATIONS));
    const settings = available ? await this.settingsOf(tenant.id, branch.id) : null;
    if (!tenant || !branch || !settings?.onlineEnabled) throw new NotFoundException('Online booking is not open for this restaurant');
    return { tenant, branch, settings, tz: branch.timeZone ?? tenant.timeZone };
  }

  async publicInfo(slug: string, branchCode: string) {
    const { tenant, branch, settings, tz } = await this.publicPlace(slug, branchCode);
    return { restaurant: tenant.name, branch: branch.name, timeZone: tz, today: localDateOf(new Date(), tz), maxPartySize: settings.maxPartySize, horizonDays: settings.horizonDays, guestNote: settings.guestNote };
  }

  /** Times on a local date a party can still book. */
  async publicSlots(slug: string, branchCode: string, date: string, partySize: number, now = new Date()) {
    const p = await this.publicPlace(slug, branchCode);
    return this.freeSlots(p, date, partySize, now);
  }

  private async freeSlots(p: Awaited<ReturnType<ReservationsService['publicPlace']>>, date: string, partySize: number, now: Date, m: EntityManager = this.dataSource.manager) {
    const { tenant, branch, settings, tz } = p;
    if (!isLocalDate(date)) throw new BadRequestException('Date as YYYY-MM-DD');
    if (!Number.isInteger(partySize) || partySize < 1) throw new BadRequestException('Guests: 1 or more');
    if (partySize > settings.maxPartySize) return [];
    const today = localDateOf(now, tz);
    const horizon = localDateOf(new Date(now.getTime() + settings.horizonDays * 24 * 60 * MINUTE), tz);
    if (date < today || date > horizon) return [];
    const times: { time: string; at: Date }[] = [];
    for (let t = minutesOf(settings.firstTime); t <= minutesOf(settings.lastTime); t += settings.slotMinutes) {
      const at = localToInstant(date, timeOfMinutes(t), tz);
      if (at.getTime() >= now.getTime() + settings.minNoticeMinutes * MINUTE) times.push({ time: timeOfMinutes(t), at });
    }
    if (!times.length) return [];
    const tables = await this.tables(tenant.id, branch.id, m);
    if (!tables.length) return times.map((t) => t.time); // no floor plan: staff seat people as they come
    const booked = await this.activeBetween(m, tenant.id, branch.id, times[0]!.at.getTime(), times[times.length - 1]!.at.getTime() + settings.durationMinutes * MINUTE);
    return times.filter(({ at }) => !!this.pickTable(tables, booked, partySize, at.getTime(), at.getTime() + settings.durationMinutes * MINUTE)).map((t) => t.time);
  }

  /** The smallest free table that seats the party. */
  private pickTable(tables: DiningTableEntity[], booked: ReservationEntity[], partySize: number, start: number, end: number) {
    const taken = new Set(booked.filter((b) => overlaps(b, start, end)).flatMap((b) => b.tableIds));
    return tables.find((t) => t.seats >= partySize && !taken.has(t.id)) ?? null;
  }

  async publicBook(slug: string, branchCode: string, input: { date: string; time: string; partySize: number; guestName: string; guestPhone: string; note?: string | null }, now = new Date()) {
    const p = await this.publicPlace(slug, branchCode);
    const { tenant, branch, settings, tz } = p;
    return this.dataSource.transaction(async (m) => {
      // One booking at a time per branch, so two guests cannot take the last table together.
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`reservation:${branch.id}`]);
      if (!(await this.freeSlots(p, input.date, input.partySize, now, m)).includes(input.time)) throw new ConflictException('That time is no longer free. Pick another time.');
      const clean = this.clean({ ...input, durationMinutes: settings.durationMinutes, depositMinor: 0 }, null, tz, settings);
      const sameDay = await m
        .createQueryBuilder(ReservationEntity, 'r')
        .where('r.tenantId = :t AND r.branchId = :b AND r.guestPhone = :phone AND r.status IN (:...active)', { t: tenant.id, b: branch.id, phone: clean.guestPhone, active: ACTIVE })
        .andWhere(new Brackets((q) => q.where('r.startsAt >= :from AND r.startsAt < :to', { from: localToInstant(input.date, '00:00', tz), to: new Date(localToInstant(input.date, '00:00', tz).getTime() + 24 * 60 * MINUTE) })))
        .getCount();
      if (sameDay >= 2) throw new ConflictException('You already have bookings that day. Call the restaurant to change them.');
      const tables = await this.tables(tenant.id, branch.id, m);
      const start = clean.startsAt.getTime();
      const end = start + clean.durationMinutes * MINUTE;
      const table = tables.length ? this.pickTable(tables, await this.activeBetween(m, tenant.id, branch.id, start, end), clean.partySize, start, end) : null;
      if (tables.length && !table) throw new ConflictException('That time is no longer free. Pick another time.');
      const r = await m.save(m.create(ReservationEntity, { tenantId: tenant.id, branchId: branch.id, reference: await this.newReference(m, tenant.id), tableIds: table ? [table.id] : [], source: 'ONLINE', status: 'BOOKED', ...clean }));
      return { reference: r.reference, restaurant: tenant.name, branch: branch.name, date: localDateOf(r.startsAt, tz), time: localTimeOf(r.startsAt, tz), partySize: r.partySize };
    });
  }
}
