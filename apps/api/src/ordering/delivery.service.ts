import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { localDateOf, localToInstant } from '../reservations/zoned-time.js';
import { DeliveryDriverEntity, DeliveryJobEntity, DeliveryZoneEntity, type DeliveryStatus } from './ordering.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v: string | null | undefined, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Which step may follow which. */
const NEXT: Record<DeliveryStatus, DeliveryStatus[]> = {
  WAITING: ['ASSIGNED', 'FAILED'],
  ASSIGNED: ['ASSIGNED', 'PICKED_UP', 'WAITING', 'FAILED'],
  PICKED_UP: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  FAILED: [],
};

/** Phase 6, delivery: zones and fees, drivers, the delivery board and cash collected. */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private async branch(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const b = await this.dataSource.getRepository(BranchEntity).findOneBy({ tenantId: ctx.tenantId, id: branchId });
    if (!b) throw new NotFoundException('Branch not found');
    return b;
  }

  // ---------- zones ----------

  async zones(ctx: TenantContext, branchId: string) {
    await this.branch(ctx, branchId);
    const rows = await this.dataSource.getRepository(DeliveryZoneEntity).find({ where: { tenantId: ctx.tenantId, branchId }, order: { name: 'ASC' } });
    return rows.map((z) => ({ id: z.id, name: z.name, areas: z.areas, feeMinor: z.feeMinor, minOrderMinor: z.minOrderMinor, active: z.active }));
  }

  async saveZone(ctx: TenantContext, branchId: string, id: string | null, input: { name: string; areas?: string | null; feeMinor: number; minOrderMinor?: number; active?: boolean }) {
    await this.branch(ctx, branchId);
    const name = clean(input.name, 60);
    if (!name) throw new BadRequestException('Name the area');
    const repo = this.dataSource.getRepository(DeliveryZoneEntity);
    const z = id ? await repo.findOneBy({ tenantId: ctx.tenantId, branchId, id }) : repo.create({ tenantId: ctx.tenantId, branchId });
    if (!z) throw new NotFoundException('Area not found');
    Object.assign(z, { name, areas: clean(input.areas, 300), feeMinor: input.feeMinor, minOrderMinor: input.minOrderMinor ?? 0, active: input.active ?? true });
    const saved = await repo.save(z);
    await this.audit.record(ctx, { action: id ? 'delivery.zone.update' : 'delivery.zone.create', entityType: 'delivery_zone', entityId: saved.id, detail: { name, feeMinor: z.feeMinor } });
    return { id: saved.id };
  }

  // ---------- drivers ----------

  async drivers(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(DeliveryDriverEntity).find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } });
    return rows.filter((d) => !ctx.branchId || !d.branchId || d.branchId === ctx.branchId).map((d) => ({ id: d.id, name: d.name, phone: d.phone, branchId: d.branchId, active: d.active }));
  }

  async saveDriver(ctx: TenantContext, id: string | null, input: { name: string; phone?: string | null; branchId?: string | null; active?: boolean }) {
    const name = clean(input.name, 80);
    if (!name) throw new BadRequestException('Name the driver');
    if (input.branchId) await this.branch(ctx, input.branchId);
    const repo = this.dataSource.getRepository(DeliveryDriverEntity);
    const d = id ? await repo.findOneBy({ tenantId: ctx.tenantId, id }) : repo.create({ tenantId: ctx.tenantId });
    if (!d) throw new NotFoundException('Driver not found');
    if (d.branchId) assertBranchAccess(ctx, d.branchId);
    Object.assign(d, { name, phone: clean(input.phone, 30), branchId: input.branchId ?? null, active: input.active ?? true });
    const saved = await repo.save(d);
    await this.audit.record(ctx, { action: id ? 'delivery.driver.update' : 'delivery.driver.create', entityType: 'delivery_driver', entityId: saved.id, detail: { name } });
    return { id: saved.id };
  }

  // ---------- jobs ----------

  /** The delivery board for one local day. */
  async jobs(ctx: TenantContext, branchId: string, date?: string) {
    const b = await this.branch(ctx, branchId);
    const tz = b.timeZone ?? (await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId })).timeZone;
    const day = date && DATE.test(date) ? date : localDateOf(new Date(), tz);
    const rows = await this.dataSource.getRepository(DeliveryJobEntity).find({ where: { tenantId: ctx.tenantId, branchId, createdAt: Between(localToInstant(day, '00:00', tz), localToInstant(addDays(day, 1), '00:00', tz)) }, order: { createdAt: 'ASC' } });
    // Unfinished ones from earlier days stay on the board.
    const open = await this.dataSource.getRepository(DeliveryJobEntity).find({ where: { tenantId: ctx.tenantId, branchId, status: In(['WAITING', 'ASSIGNED', 'PICKED_UP']), finishedAt: IsNull() } });
    const all = [...new Map([...open, ...rows].map((j) => [j.id, j])).values()].sort((a, b2) => a.createdAt.getTime() - b2.createdAt.getTime());
    const drivers = new Map((await this.dataSource.getRepository(DeliveryDriverEntity).findBy({ tenantId: ctx.tenantId })).map((d) => [d.id, d.name]));
    return { date: day, jobs: all.map((j) => ({ ...this.view(j), driverName: j.driverId ? (drivers.get(j.driverId) ?? '?') : null })) };
  }

  private view(j: DeliveryJobEntity) {
    return { id: j.id, receiptNo: j.receiptNo, customerName: j.customerName, customerPhone: j.customerPhone, address: j.address, feeMinor: j.feeMinor, collectMinor: j.collectMinor, collectedMinor: j.collectedMinor, driverId: j.driverId, status: j.status, failReason: j.failReason, online: !!j.incomingOrderId, createdAt: j.createdAt.toISOString(), pickedUpAt: j.pickedUpAt?.toISOString() ?? null, finishedAt: j.finishedAt?.toISOString() ?? null };
  }

  /** A delivery for a till order (phone orders): found by its receipt number once the till has synced it. */
  async createJob(ctx: TenantContext, branchId: string, input: { receiptNo: string; zoneId?: string | null; feeMinor?: number; address?: string | null; paid?: boolean }) {
    await this.branch(ctx, branchId);
    const sale = await this.dataSource.getRepository(SalesOrderEntity).findOne({ where: { tenantId: ctx.tenantId, branchId, receiptNo: input.receiptNo?.trim() } });
    if (!sale) throw new NotFoundException('No order with that receipt number has reached the cloud yet');
    if (await this.dataSource.getRepository(DeliveryJobEntity).existsBy({ tenantId: ctx.tenantId, branchId, receiptNo: sale.receiptNo, status: In(['WAITING', 'ASSIGNED', 'PICKED_UP']) })) throw new ConflictException('That order is already on the board');
    const zone = input.zoneId ? await this.dataSource.getRepository(DeliveryZoneEntity).findOneBy({ tenantId: ctx.tenantId, branchId, id: input.zoneId }) : null;
    if (input.zoneId && !zone) throw new BadRequestException('Unknown delivery area');
    const address = clean(input.address, 300) ?? clean(sale.snapshot.deliveryAddress, 300);
    if (!address) throw new BadRequestException('Give the delivery address');
    const fee = input.feeMinor ?? zone?.feeMinor ?? 0;
    const paid = input.paid ?? sale.status === 'PAID';
    const repo = this.dataSource.getRepository(DeliveryJobEntity);
    const j = await repo.save(repo.create({ tenantId: ctx.tenantId, branchId, incomingOrderId: null, receiptNo: sale.receiptNo, customerName: sale.customerName, customerPhone: sale.snapshot.customerPhone ?? null, address, zoneId: zone?.id ?? null, feeMinor: fee, collectMinor: (paid ? 0 : sale.totalMinor) + fee, collectedMinor: null, driverId: null, status: 'WAITING', failReason: null, pickedUpAt: null, finishedAt: null }));
    await this.audit.record(ctx, { action: 'delivery.job.create', entityType: 'delivery_job', entityId: j.id, detail: { receiptNo: j.receiptNo, feeMinor: fee } });
    return this.view(j);
  }

  async move(ctx: TenantContext, id: string, input: { status: DeliveryStatus; driverId?: string | null; collectedMinor?: number; reason?: string | null }) {
    return this.dataSource.transaction(async (m) => {
      const j = await m.findOne(DeliveryJobEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!j) throw new NotFoundException('Delivery not found');
      assertBranchAccess(ctx, j.branchId);
      if (!NEXT[j.status].includes(input.status)) throw new ConflictException(`A ${j.status.toLowerCase().replace('_', ' ')} delivery cannot become ${input.status.toLowerCase().replace('_', ' ')}`);
      if (input.status === 'ASSIGNED') {
        const d = input.driverId ? await m.findOneBy(DeliveryDriverEntity, { tenantId: ctx.tenantId, id: input.driverId, active: true }) : null;
        if (!d || (d.branchId && d.branchId !== j.branchId)) throw new BadRequestException('Choose a driver');
        j.driverId = d.id;
      }
      if (input.status === 'WAITING') j.driverId = null;
      if (input.status === 'PICKED_UP') j.pickedUpAt = new Date();
      if (input.status === 'DELIVERED') {
        const got = input.collectedMinor ?? j.collectMinor;
        if (!Number.isInteger(got) || got < 0) throw new BadRequestException('Cash collected must be zero or more');
        j.collectedMinor = got;
        j.finishedAt = new Date();
      }
      if (input.status === 'FAILED') {
        const why = clean(input.reason, 200);
        if (!why) throw new BadRequestException('Say what went wrong');
        j.failReason = why;
        j.finishedAt = new Date();
      }
      j.status = input.status;
      await m.save(j);
      await this.audit.record(ctx, { action: `delivery.job.${input.status.toLowerCase()}`, entityType: 'delivery_job', entityId: j.id, detail: { driverId: j.driverId, collectedMinor: j.collectedMinor, reason: j.failReason } }, m);
      return this.view(j);
    });
  }

  /** Deliveries per driver over a period, with cash to hand in (collected less what was owed). */
  async report(ctx: TenantContext, from: string, to: string, branchId?: string) {
    if (!DATE.test(from ?? '') || !DATE.test(to ?? '') || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    const branches = branchId ? [await this.branch(ctx, branchId)] : (await this.dataSource.getRepository(BranchEntity).findBy({ tenantId: ctx.tenantId })).filter((b) => !ctx.branchId || b.id === ctx.branchId);
    if (!branches.length) return { from, to, delivered: 0, failed: 0, feesMinor: 0, collectedMinor: 0, shortMinor: 0, averageMinutes: null, byDriver: [] };
    const tz = branches[0]!.timeZone ?? (await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId })).timeZone;
    const rows = await this.dataSource.getRepository(DeliveryJobEntity).find({ where: { tenantId: ctx.tenantId, branchId: In(branches.map((b) => b.id)), status: In(['DELIVERED', 'FAILED']), finishedAt: Between(localToInstant(from, '00:00', tz), localToInstant(addDays(to, 1), '00:00', tz)) } });
    const names = new Map((await this.dataSource.getRepository(DeliveryDriverEntity).findBy({ tenantId: ctx.tenantId })).map((d) => [d.id, d.name]));
    const by = new Map<string, { driverId: string | null; name: string; delivered: number; failed: number; collectedMinor: number; shortMinor: number; minutes: number }>();
    let minutes = 0;
    let timed = 0;
    for (const j of rows) {
      const k = j.driverId ?? '-';
      const r = by.get(k) ?? { driverId: j.driverId, name: j.driverId ? (names.get(j.driverId) ?? '?') : 'No driver', delivered: 0, failed: 0, collectedMinor: 0, shortMinor: 0, minutes: 0 };
      if (j.status === 'DELIVERED') {
        r.delivered++;
        r.collectedMinor += j.collectedMinor ?? 0;
        r.shortMinor += Math.max(0, j.collectMinor - (j.collectedMinor ?? 0));
        if (j.pickedUpAt && j.finishedAt) {
          const mins = (j.finishedAt.getTime() - j.pickedUpAt.getTime()) / 60_000;
          r.minutes += mins;
          minutes += mins;
          timed++;
        }
      } else r.failed++;
      by.set(k, r);
    }
    const list = [...by.values()].sort((a, b) => b.delivered - a.delivered);
    return {
      from,
      to,
      delivered: list.reduce((s, r) => s + r.delivered, 0),
      failed: list.reduce((s, r) => s + r.failed, 0),
      feesMinor: rows.filter((j) => j.status === 'DELIVERED').reduce((s, j) => s + j.feeMinor, 0),
      collectedMinor: list.reduce((s, r) => s + r.collectedMinor, 0),
      shortMinor: list.reduce((s, r) => s + r.shortMinor, 0),
      averageMinutes: timed ? Math.round(minutes / timed) : null,
      byDriver: list.map(({ minutes: mins, ...r }) => ({ ...r, averageMinutes: r.delivered && mins ? Math.round(mins / r.delivered) : null })),
    };
  }
}
