import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { DEFAULT_KITCHEN_STATION } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { KitchenStationEntity } from './kitchen.entities.js';
import { kitchenFigures } from './kitchen-report.js';

export interface KitchenStationInput {
  code: string;
  name: string;
  targetMinutes?: number;
  branchIds?: string[];
  sortOrder?: number;
}

/** A station as a till needs it: name and target for the kitchen screen. */
export interface TillKitchenStation {
  code: string;
  name: string;
  targetMinutes: number;
}

const MAX_DAYS = 92;
const hourIn = (iso: string, timeZone: string) => Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(new Date(iso))) % 24;

/** Kitchen stations and the kitchen report (Phase 2, KDS). */
@Injectable()
export class KitchenService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private repo() {
    return this.dataSource.getRepository(KitchenStationEntity);
  }

  list(ctx: TenantContext) {
    return this.repo().find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', code: 'ASC' } });
  }

  /** The stations a till at this branch shows. */
  async forTill(tenantId: string, branchId: string): Promise<TillKitchenStation[]> {
    const rows = await this.repo().find({ where: { tenantId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', code: 'ASC' } });
    return rows.filter((r) => r.branchIds.length === 0 || r.branchIds.includes(branchId)).map((r) => ({ code: r.code, name: r.name, targetMinutes: r.targetMinutes }));
  }

  async save(ctx: TenantContext, id: string | null, input: KitchenStationInput) {
    const code = String(input.code ?? '').trim().toUpperCase().replace(/\s+/g, '_');
    const name = String(input.name ?? '').trim();
    if (!/^[A-Z0-9_]{1,40}$/.test(code)) throw new BadRequestException('Station code: letters, digits and _ (e.g. GRILL)');
    if (!name) throw new BadRequestException('Give the station a name');
    const targetMinutes = input.targetMinutes ?? 15;
    if (!Number.isInteger(targetMinutes) || targetMinutes < 1 || targetMinutes > 240) throw new BadRequestException('Target time must be 1 to 240 minutes');
    const branchIds = [...new Set(input.branchIds ?? [])];
    return this.dataSource.transaction(async (m) => {
      if (branchIds.length) {
        const n = await m.count(BranchEntity, { where: branchIds.map((b) => ({ tenantId: ctx.tenantId, id: b })) });
        if (n !== branchIds.length) throw new BadRequestException('A branch on this station was not found');
      }
      const clash = await m.findOne(KitchenStationEntity, { where: { tenantId: ctx.tenantId, code, archivedAt: IsNull() } });
      if (clash && clash.id !== id) throw new ConflictException(`There is already a ${code} station`);
      let row: KitchenStationEntity;
      if (id) {
        const found = await m.findOne(KitchenStationEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
        if (!found) throw new NotFoundException('Station not found');
        row = found;
      } else row = m.create(KitchenStationEntity, { tenantId: ctx.tenantId });
      Object.assign(row, { code, name, targetMinutes, branchIds, sortOrder: input.sortOrder ?? row.sortOrder ?? 0 });
      row = await m.save(row);
      // Tills pick up station names at their next check-in.
      await this.audit.record(ctx, { action: id ? 'kitchen.station.update' : 'kitchen.station.create', entityType: 'kitchen_station', entityId: row.id, detail: { code, name, targetMinutes } }, m);
      return row;
    });
  }

  async archive(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(KitchenStationEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
      if (!row) throw new NotFoundException('Station not found');
      row.archivedAt = new Date();
      await m.save(row);
      await this.audit.record(ctx, { action: 'kitchen.station.archive', entityType: 'kitchen_station', entityId: id, detail: { code: row.code } }, m);
    });
  }

  /** Kitchen performance: prep time and late tickets per station, from synced orders. */
  async report(ctx: TenantContext, from: string, to: string, branchId?: string) {
    if (to < from) throw new BadRequestException('to is before from');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at a time`);
    const branchRepo = this.dataSource.getRepository(BranchEntity);
    let branches: BranchEntity[];
    if (branchId) {
      assertBranchAccess(ctx, branchId);
      const b = await branchRepo.findOneBy({ tenantId: ctx.tenantId, id: branchId });
      if (!b) throw new NotFoundException('Branch not found');
      branches = [b];
    } else branches = ctx.branchId ? await branchRepo.findBy({ tenantId: ctx.tenantId, id: ctx.branchId }) : await branchRepo.findBy({ tenantId: ctx.tenantId });
    if (!branches.length) throw new NotFoundException('No branches');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const orders = await this.dataSource
      .getRepository(SalesOrderEntity)
      .createQueryBuilder('o')
      .select(['o.id', 'o.branchId', 'o.snapshot'])
      .where('o."tenantId" = :t AND o."branchId" IN (:...b) AND o."businessDate" BETWEEN :from AND :to', { t: ctx.tenantId, b: branches.map((x) => x.id), from, to })
      .getMany();
    const stations = new Map((await this.list(ctx)).map((s) => [s.code, { name: s.name, targetMinutes: s.targetMinutes }]));
    // One time zone for the hours: the branch's when one branch is shown, else the restaurant's.
    const tz = (branches.length === 1 ? branches[0]!.timeZone : null) ?? tenant.timeZone;
    const figures = kitchenFigures(orders.map((o) => o.snapshot), stations, (iso) => hourIn(iso, tz));
    const all = figures.reduce((s, f) => ({ tickets: s.tickets + f.tickets, timed: s.timed + f.timed, late: s.late + f.late, cancelled: s.cancelled + f.cancelled }), { tickets: 0, timed: 0, late: 0, cancelled: 0 });
    return { from, to, branchIds: branches.map((b) => b.id), defaultStation: DEFAULT_KITCHEN_STATION, totals: { ...all, lateBp: all.timed ? Math.round((all.late / all.timed) * 10000) : 0 }, stations: figures };
  }
}
