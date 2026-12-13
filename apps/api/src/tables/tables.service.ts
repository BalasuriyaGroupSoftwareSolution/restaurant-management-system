import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import type { TillFloorPlan } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { DiningTableEntity, FloorPlanEntity } from './tables.entities.js';

export interface FloorPlanInput {
  name: string;
  width?: number;
  height?: number;
  sortOrder?: number;
}
export interface TableInput {
  label: string;
  seats?: number;
  shape?: 'SQUARE' | 'ROUND' | 'LONG';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

const view = (p: FloorPlanEntity, tables: DiningTableEntity[]) => ({
  id: p.id,
  branchId: p.branchId,
  name: p.name,
  width: p.width,
  height: p.height,
  sortOrder: p.sortOrder,
  tables: tables.filter((t) => t.floorPlanId === p.id).map((t) => ({ id: t.id, label: t.label, seats: t.seats, shape: t.shape, x: t.x, y: t.y, w: t.w, h: t.h })),
});

/** Floor plans and tables per branch. Archived, never deleted: old orders keep their table. */
@Injectable()
export class TablesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private async branch(ctx: TenantContext, branchId: string, m: EntityManager = this.dataSource.manager) {
    assertBranchAccess(ctx, branchId);
    const b = await m.findOne(BranchEntity, { where: { tenantId: ctx.tenantId, id: branchId } });
    if (!b) throw new NotFoundException('Branch not found');
    return b;
  }

  private async plan(ctx: TenantContext, id: string, m: EntityManager) {
    const p = await m.findOne(FloorPlanEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
    if (!p) throw new NotFoundException('Floor plan not found');
    assertBranchAccess(ctx, p.branchId);
    return p;
  }

  async list(ctx: TenantContext, branchId: string) {
    await this.branch(ctx, branchId);
    return this.plansOf(ctx.tenantId, branchId, true);
  }

  private async plansOf(tenantId: string, branchId: string, full: boolean) {
    const plans = await this.dataSource.getRepository(FloorPlanEntity).find({ where: { tenantId, branchId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', name: 'ASC' } });
    const tables = await this.dataSource.getRepository(DiningTableEntity).find({ where: { tenantId, branchId, archivedAt: IsNull() }, order: { label: 'ASC' } });
    return plans.map((p) => {
      const v = view(p, tables);
      return full ? v : { id: v.id, name: v.name, width: v.width, height: v.height, tables: v.tables };
    });
  }

  /** What a till at this branch draws. */
  forTill(tenantId: string, branchId: string): Promise<TillFloorPlan[]> {
    return this.plansOf(tenantId, branchId, false);
  }

  private cleanPlan(input: FloorPlanInput) {
    const name = String(input.name ?? '').trim();
    const width = input.width ?? 12;
    const height = input.height ?? 8;
    if (!name) throw new BadRequestException('Give the area a name');
    if (!Number.isInteger(width) || width < 4 || width > 40 || !Number.isInteger(height) || height < 4 || height > 40) throw new BadRequestException('The plan is 4 to 40 cells each way');
    return { name, width, height, sortOrder: input.sortOrder ?? 0 };
  }

  async createPlan(ctx: TenantContext, branchId: string, input: FloorPlanInput) {
    const clean = this.cleanPlan(input);
    return this.dataSource.transaction(async (m) => {
      await this.branch(ctx, branchId, m);
      const p = await m.save(m.create(FloorPlanEntity, { tenantId: ctx.tenantId, branchId, ...clean }));
      await this.audit.record(ctx, { action: 'tables.plan.create', entityType: 'floor_plan', entityId: p.id, detail: clean }, m);
      return view(p, []);
    });
  }

  async updatePlan(ctx: TenantContext, id: string, input: FloorPlanInput) {
    const clean = this.cleanPlan(input);
    return this.dataSource.transaction(async (m) => {
      const p = await this.plan(ctx, id, m);
      const tables = await m.find(DiningTableEntity, { where: { tenantId: ctx.tenantId, floorPlanId: id, archivedAt: IsNull() } });
      if (tables.some((t) => t.x + t.w > clean.width || t.y + t.h > clean.height)) throw new BadRequestException('A table would be outside the smaller plan. Move it first.');
      Object.assign(p, clean);
      await m.save(p);
      await this.audit.record(ctx, { action: 'tables.plan.update', entityType: 'floor_plan', entityId: id, detail: clean }, m);
      return view(p, tables);
    });
  }

  async archivePlan(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const p = await this.plan(ctx, id, m);
      const now = new Date();
      p.archivedAt = now;
      await m.save(p);
      await m.update(DiningTableEntity, { tenantId: ctx.tenantId, floorPlanId: id, archivedAt: IsNull() }, { archivedAt: now });
      await this.audit.record(ctx, { action: 'tables.plan.archive', entityType: 'floor_plan', entityId: id, detail: { name: p.name } }, m);
    });
  }

  private cleanTable(input: TableInput, plan: FloorPlanEntity, current?: DiningTableEntity) {
    const label = String(input.label ?? '').trim();
    if (!label || label.length > 20) throw new BadRequestException('Table name: 1 to 20 characters');
    const seats = input.seats ?? current?.seats ?? 4;
    if (!Number.isInteger(seats) || seats < 1 || seats > 100) throw new BadRequestException('Seats: 1 to 100');
    const shape = input.shape ?? current?.shape ?? 'SQUARE';
    if (!['SQUARE', 'ROUND', 'LONG'].includes(shape)) throw new BadRequestException('Shape: SQUARE, ROUND or LONG');
    const box = { x: input.x ?? current?.x ?? 0, y: input.y ?? current?.y ?? 0, w: input.w ?? current?.w ?? (shape === 'LONG' ? 2 : 1), h: input.h ?? current?.h ?? 1 };
    if (Object.values(box).some((n) => !Number.isInteger(n)) || box.x < 0 || box.y < 0 || box.w < 1 || box.h < 1 || box.x + box.w > plan.width || box.y + box.h > plan.height) throw new BadRequestException('The table must be inside the plan');
    return { label, seats, shape, ...box };
  }

  private async labelFree(m: EntityManager, tenantId: string, branchId: string, label: string, id: string | null) {
    const clash = await m.findOne(DiningTableEntity, { where: { tenantId, branchId, label, archivedAt: IsNull() } });
    if (clash && clash.id !== id) throw new ConflictException(`There is already a table ${label} at this branch`);
  }

  async createTable(ctx: TenantContext, planId: string, input: TableInput) {
    return this.dataSource.transaction(async (m) => {
      const plan = await this.plan(ctx, planId, m);
      const clean = this.cleanTable(input, plan);
      await this.labelFree(m, ctx.tenantId, plan.branchId, clean.label, null);
      const t = await m.save(m.create(DiningTableEntity, { tenantId: ctx.tenantId, branchId: plan.branchId, floorPlanId: plan.id, ...clean }));
      await this.audit.record(ctx, { action: 'tables.table.create', entityType: 'dining_table', entityId: t.id, detail: clean }, m);
      return t;
    });
  }

  async updateTable(ctx: TenantContext, id: string, input: TableInput & { floorPlanId?: string }) {
    return this.dataSource.transaction(async (m) => {
      const t = await m.findOne(DiningTableEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
      if (!t) throw new NotFoundException('Table not found');
      assertBranchAccess(ctx, t.branchId);
      const plan = await this.plan(ctx, input.floorPlanId ?? t.floorPlanId, m);
      if (plan.branchId !== t.branchId) throw new BadRequestException('A table stays in its branch');
      const clean = this.cleanTable(input, plan, t);
      await this.labelFree(m, ctx.tenantId, t.branchId, clean.label, id);
      Object.assign(t, clean, { floorPlanId: plan.id });
      await m.save(t);
      await this.audit.record(ctx, { action: 'tables.table.update', entityType: 'dining_table', entityId: id, detail: clean }, m);
      return t;
    });
  }

  async archiveTable(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const t = await m.findOne(DiningTableEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
      if (!t) throw new NotFoundException('Table not found');
      assertBranchAccess(ctx, t.branchId);
      t.archivedAt = new Date();
      await m.save(t);
      await this.audit.record(ctx, { action: 'tables.table.archive', entityType: 'dining_table', entityId: id, detail: { label: t.label } }, m);
    });
  }
}
