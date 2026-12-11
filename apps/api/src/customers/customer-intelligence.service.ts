import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { localHourAndWeekday, purchaseStats, rankItems, type PurchaseOrder } from './customer-stats.js';
import { BUILT_IN_SEGMENTS, segmentMatches, segmentRuleProblems, type SegmentRule } from './segments.js';
import { CustomerSegmentEntity } from './entities/customer-segment.entity.js';
import { CustomerStatsEntity } from './entities/customer-stats.entity.js';

const DAY = 86_400_000;
const BATCH = 200;

export interface SegmentInput {
  key?: string;
  name: string;
  description?: string | null;
  rule: SegmentRule;
  active?: boolean;
}

/** A customer group as the back office shows it. */
export interface SegmentView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  rule: SegmentRule;
  builtIn: boolean;
  active: boolean;
  members: number;
}

/**
 * Customer intelligence (Stage 8): each customer's purchase figures and the
 * groups (segments) they are in, kept in customer_stats.
 *
 * - Only PAID orders are purchases; voided, refunded and unpaid orders never count.
 * - Refreshed for a customer when one of their orders reaches the cloud, and
 *   for everyone every night (so "inactive" and "last 30 days" move on even
 *   when nobody buys).
 * - Group membership is always worked out from the group's rule. When a
 *   customer's groups or paid order count change, the customer's updatedAt
 *   moves, so tills download the new groups with the next customer pull.
 */
@Injectable()
export class CustomerIntelligenceService {
  private readonly logger = new Logger(CustomerIntelligenceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /* ---------------------------- groups (segments) --------------------------- */

  /** Adds the starting groups a tenant does not have yet. Safe to call often. */
  async ensureBuiltIns(tenantId: string, m: EntityManager = this.dataSource.manager): Promise<void> {
    const have = new Set((await m.find(CustomerSegmentEntity, { where: { tenantId }, select: { key: true } })).map((s) => s.key));
    for (const s of BUILT_IN_SEGMENTS) {
      if (have.has(s.key)) continue;
      // Two requests at once may both try: the unique (tenantId, key) keeps one.
      await m.query(
        `INSERT INTO customer_segment (id, "tenantId", key, name, description, rule, "builtIn", active) VALUES ($1, $2, $3, $4, $5, $6, true, true) ON CONFLICT ("tenantId", key) DO NOTHING`,
        [generateShortId(), tenantId, s.key, s.name, s.description, JSON.stringify(s.rule)],
      );
    }
  }

  async listSegments(ctx: TenantContext): Promise<SegmentView[]> {
    await this.ensureBuiltIns(ctx.tenantId);
    const rows = await this.dataSource.getRepository(CustomerSegmentEntity).find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { builtIn: 'DESC', name: 'ASC' } });
    const counts = new Map<string, number>(
      (
        await this.dataSource.query(
          `SELECT k AS key, count(*)::int AS members
             FROM customer_stats s CROSS JOIN LATERAL unnest(s.segments) AS k
             JOIN customer c ON c.id = s."customerId" AND c.status = 'ACTIVE'
            WHERE s."tenantId" = $1 GROUP BY k`,
          [ctx.tenantId],
        )
      ).map((r: { key: string; members: number }) => [r.key, r.members]),
    );
    return rows.map((s) => this.toView(s, s.active ? (counts.get(s.key) ?? 0) : 0));
  }

  async createSegment(ctx: TenantContext, input: SegmentInput): Promise<SegmentView> {
    const key = (input.key ?? input.name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
    if (!/^[A-Z][A-Z0-9_]{1,23}$/.test(key)) throw new BadRequestException('The group code must start with a letter and use letters, numbers and _');
    this.checkRule(input.rule);
    const repo = this.dataSource.getRepository(CustomerSegmentEntity);
    if (await repo.findOne({ where: { tenantId: ctx.tenantId, key } })) throw new ConflictException(`A group with the code ${key} already exists`);
    const row = await repo.save(repo.create({ tenantId: ctx.tenantId, key, name: input.name.trim(), description: input.description?.trim() || null, rule: input.rule, builtIn: false, active: input.active ?? true, archivedAt: null }));
    await this.audit.record(ctx, { action: 'segment.create', entityType: 'customer_segment', entityId: row.id, detail: { key, rule: input.rule } });
    await this.refreshTenant(ctx.tenantId);
    return (await this.listSegments(ctx)).find((s) => s.id === row.id)!;
  }

  async updateSegment(ctx: TenantContext, id: string, input: Partial<SegmentInput>): Promise<SegmentView> {
    const repo = this.dataSource.getRepository(CustomerSegmentEntity);
    const row = await repo.findOne({ where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
    if (!row) throw new NotFoundException('Customer group not found');
    if (input.rule) {
      this.checkRule(input.rule);
      row.rule = input.rule;
    }
    if (input.name !== undefined) row.name = input.name.trim();
    if (input.description !== undefined) row.description = input.description?.trim() || null;
    if (input.active !== undefined) row.active = input.active;
    await repo.save(row);
    await this.audit.record(ctx, { action: 'segment.update', entityType: 'customer_segment', entityId: row.id, detail: { rule: row.rule, active: row.active } });
    await this.refreshTenant(ctx.tenantId);
    return (await this.listSegments(ctx)).find((s) => s.id === row.id)!;
  }

  /** Built-in groups can be switched off but not removed; promotions may name them. */
  async archiveSegment(ctx: TenantContext, id: string): Promise<void> {
    const repo = this.dataSource.getRepository(CustomerSegmentEntity);
    const row = await repo.findOne({ where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
    if (!row) throw new NotFoundException('Customer group not found');
    if (row.builtIn) throw new BadRequestException('A starting group cannot be removed. Switch it off instead.');
    row.archivedAt = new Date();
    row.active = false;
    await repo.save(row);
    await this.audit.record(ctx, { action: 'segment.archive', entityType: 'customer_segment', entityId: row.id, detail: { key: row.key } });
    await this.refreshTenant(ctx.tenantId);
  }

  /** Customers in a group, biggest spenders first. */
  async members(ctx: TenantContext, key: string, limit = 100) {
    const rows: { id: string; name: string; phone: string; orders: number; totalSpendMinor: string; lastPurchaseAt: Date | null }[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.phone, s.orders, s."totalSpendMinor", s."lastPurchaseAt"
         FROM customer_stats s JOIN customer c ON c.id = s."customerId"
        WHERE s."tenantId" = $1 AND $2 = ANY(s.segments) AND c.status = 'ACTIVE'
        ORDER BY s."totalSpendMinor" DESC, c.name ASC LIMIT $3`,
      [ctx.tenantId, key, Math.min(Math.max(limit, 1), 500)],
    );
    return rows.map((r) => ({ ...r, totalSpendMinor: Number(r.totalSpendMinor), lastPurchaseAt: r.lastPurchaseAt ? new Date(r.lastPurchaseAt).toISOString() : null }));
  }

  /** Group keys a customer is in now (from the last refresh). */
  async segmentsOf(tenantId: string, customerId: string, m: EntityManager = this.dataSource.manager): Promise<string[]> {
    const row = await m.findOne(CustomerStatsEntity, { where: { tenantId, customerId }, select: { segments: true } });
    return row?.segments ?? [];
  }

  async statsOf(tenantId: string, customerId: string): Promise<CustomerStatsEntity | null> {
    return this.dataSource.getRepository(CustomerStatsEntity).findOne({ where: { tenantId, customerId } });
  }

  /* -------------------------------- refreshing ------------------------------- */

  /** After an order reaches the cloud. Never fails the sync: errors are logged and the nightly run repairs it. */
  async afterOrderSynced(tenantId: string, posOrderId: string): Promise<void> {
    try {
      const order = await this.dataSource.getRepository(SalesOrderEntity).findOne({ where: { tenantId, posOrderId }, select: { id: true, customerId: true } });
      if (order?.customerId) await this.refreshCustomers(tenantId, [order.customerId]);
    } catch (e) {
      this.logger.warn(`Customer figures for order ${posOrderId} not refreshed: ${(e as Error).message}`);
    }
  }

  /** Every tenant (the nightly job). */
  async refreshAll(now = new Date()): Promise<{ tenants: number; customers: number }> {
    const tenants = await this.dataSource.getRepository(TenantEntity).find({ select: { id: true } });
    let customers = 0;
    for (const t of tenants) {
      try {
        customers += await this.refreshTenant(t.id, now);
      } catch (e) {
        this.logger.error(`Customer figures for tenant ${t.id} failed: ${(e as Error).message}`);
      }
    }
    return { tenants: tenants.length, customers };
  }

  /** Every customer of one tenant, in batches. Returns how many were refreshed. */
  async refreshTenant(tenantId: string, now = new Date()): Promise<number> {
    const ids = (await this.dataSource.getRepository(CustomerEntity).find({ where: { tenantId }, select: { id: true }, order: { id: 'ASC' } })).map((c) => c.id);
    for (let i = 0; i < ids.length; i += BATCH) await this.refreshCustomers(tenantId, ids.slice(i, i + BATCH), now);
    return ids.length;
  }

  /** Works out figures and groups for these customers and saves them. */
  async refreshCustomers(tenantId: string, customerIds: string[], now = new Date()): Promise<void> {
    if (customerIds.length === 0) return;
    await this.ensureBuiltIns(tenantId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    const segments = await this.dataSource.getRepository(CustomerSegmentEntity).find({ where: { tenantId, active: true, archivedAt: IsNull() } });
    const orders = await this.dataSource.getRepository(SalesOrderEntity).find({ where: { tenantId, customerId: In(customerIds) } });
    const branchIds = [...new Set(orders.map((o) => o.branchId))];
    const branches = branchIds.length ? await this.dataSource.getRepository(BranchEntity).find({ where: { tenantId, id: In(branchIds) } }) : [];
    const tz = new Map(branches.map((b) => [b.id, b.timeZone ?? tenant.timeZone]));
    const categoryOf = await this.categories(tenantId, orders);

    const byCustomer = new Map<string, PurchaseOrder[]>();
    for (const o of orders) {
      const at = o.paidAt ?? o.openedAt;
      const list = byCustomer.get(o.customerId!) ?? [];
      list.push({ status: o.status, totalMinor: o.totalMinor, discountMinor: o.discountMinor, businessDate: o.businessDate, at, ...localHourAndWeekday(at, tz.get(o.branchId) ?? tenant.timeZone), lines: o.snapshot.lines });
      byCustomer.set(o.customerId!, list);
    }

    const existing = new Map((await this.dataSource.getRepository(CustomerStatsEntity).find({ where: { tenantId, customerId: In(customerIds) } })).map((s) => [s.customerId, s]));
    const customers = new Map((await this.dataSource.getRepository(CustomerEntity).find({ where: { tenantId, id: In(customerIds) }, select: { id: true, status: true } })).map((c) => [c.id, c]));

    await this.dataSource.transaction(async (m) => {
      const touched: string[] = [];
      for (const customerId of customerIds) {
        if (!customers.has(customerId)) continue;
        const purchases = byCustomer.get(customerId) ?? [];
        const stats = purchaseStats(purchases);
        const paid = purchases.filter((o) => o.status === 'PAID');
        const windowed = (days: number) => paid.filter((o) => now.getTime() - o.at.getTime() <= days * DAY);
        const sum = (list: PurchaseOrder[]) => list.reduce((s, o) => s + o.totalMinor, 0);
        const [w30, w90, w365] = [windowed(30), windowed(90), windowed(365)];
        const figures = {
          orders: stats.orders,
          totalSpendMinor: stats.totalSpendMinor,
          averageOrderMinor: stats.averageOrderMinor,
          discountedOrders: stats.discountedOrders,
          lastPurchaseAt: stats.lastPurchaseAt ? new Date(stats.lastPurchaseAt) : null,
          orders30: w30.length,
          orders90: w90.length,
          orders365: w365.length,
          spend30Minor: sum(w30),
          spend90Minor: sum(w90),
          spend365Minor: sum(w365),
          favouriteProductIds: stats.favouriteProducts.map((p) => p.id),
        };
        const active = customers.get(customerId)!.status === 'ACTIVE';
        const keys = active ? segments.filter((s) => segmentMatches(s.rule, figures, now)).map((s) => s.key).sort() : [];
        const row = existing.get(customerId) ?? m.create(CustomerStatsEntity, { tenantId, customerId });
        const before = existing.has(customerId) ? `${row.orders}|${row.segments.join(',')}` : '0|';
        Object.assign(row, {
          orders: stats.orders,
          totalSpendMinor: stats.totalSpendMinor,
          averageOrderMinor: stats.averageOrderMinor,
          discountMinor: stats.discountMinor,
          discountedOrders: stats.discountedOrders,
          refundedOrders: stats.refundedOrders,
          refundedMinor: stats.refundedMinor,
          firstPurchaseAt: stats.firstPurchaseAt ? new Date(stats.firstPurchaseAt) : null,
          lastPurchaseAt: figures.lastPurchaseAt,
          visitDays: stats.visitDays,
          averageDaysBetweenVisits: stats.averageDaysBetweenVisits,
          orders30: figures.orders30,
          orders90: figures.orders90,
          orders365: figures.orders365,
          spend30Minor: figures.spend30Minor,
          spend90Minor: figures.spend90Minor,
          spend365Minor: figures.spend365Minor,
          favouriteProducts: stats.favouriteProducts,
          favouriteCategories: rankItems(paid, (l) => categoryOf.get(l.productId) ?? null),
          usualHour: stats.usualHour,
          usualWeekday: stats.usualWeekday,
          segments: keys,
          computedAt: now,
        });
        await m.save(row);
        if (before !== `${stats.orders}|${keys.join(',')}`) touched.push(customerId);
      }
      // Tills pull customers changed since their last pull: move updatedAt so the new groups reach them.
      if (touched.length) await m.query(`UPDATE customer SET "updatedAt" = now() WHERE "tenantId" = $1 AND id = ANY($2)`, [tenantId, touched]);
    });
  }

  /* --------------------------------- helpers -------------------------------- */

  private checkRule(rule: SegmentRule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new BadRequestException('The group needs a rule');
    const problems = segmentRuleProblems(rule);
    if (problems.length) throw new BadRequestException(problems.join('. '));
  }

  private toView(s: CustomerSegmentEntity, members: number): SegmentView {
    return { id: s.id, key: s.key, name: s.name, description: s.description, rule: s.rule, builtIn: s.builtIn, active: s.active, members };
  }

  private async categories(tenantId: string, orders: SalesOrderEntity[]): Promise<Map<string, { id: string; name: string }>> {
    const productIds = [...new Set(orders.flatMap((o) => o.snapshot.lines.map((l) => l.productId)))];
    if (productIds.length === 0) return new Map();
    const products = await this.dataSource.getRepository(ProductEntity).find({ where: { tenantId, id: In(productIds) }, select: { id: true, categoryId: true } });
    const categoryIds = [...new Set(products.map((p) => p.categoryId))];
    const categories = categoryIds.length ? await this.dataSource.getRepository(MenuCategoryEntity).find({ where: { tenantId, id: In(categoryIds) } }) : [];
    const names = new Map(categories.map((c) => [c.id, c.name]));
    return new Map(products.map((p) => [p.id, { id: p.categoryId, name: names.get(p.categoryId) ?? 'Other' }]));
  }
}
