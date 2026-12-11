import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { CustomerStatus, StaffRole, customerCode, customerPhoneSearchKey } from '@dineflow/shared-types';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomerStatsEntity } from './entities/customer-stats.entity.js';
import { CustomerSegmentEntity } from './entities/customer-segment.entity.js';
import { cleanEmail, nextCustomerSeq, normalisePhoneOrThrow } from './customer-records.js';
import { localHourAndWeekday, purchaseStats, rankItems, type PurchaseOrder } from './customer-stats.js';
import type { CreateCustomerDto, CustomerOrdersQueryDto, CustomerSort, ListCustomersQueryDto, UpdateCustomerDto } from './customers.dto.js';

/** A customer as the back office shows it. */
export interface CustomerView {
  id: string;
  code: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  altPhone: string | null;
  email: string | null;
  dateOfBirth: string | null;
  address: string | null;
  notes: string | null;
  status: string;
  marketingConsent: boolean;
  consentChangedAt: string | null;
  preferredChannel: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerListRow extends CustomerView {
  orders: number;
  totalSpendMinor: number;
  lastPurchaseAt: string | null;
  /** Group keys from the last refresh (customer_stats). */
  segments: string[];
}

const SORT_SQL: Record<CustomerSort, string> = {
  name: 'lower(c."name")',
  code: 'c."seq"',
  createdAt: 'c."createdAt"',
  lastPurchaseAt: 's."lastAt"',
  totalSpendMinor: 'coalesce(s."spend", 0)',
  orders: 'coalesce(s."orders", 0)',
};

const ERASED_NAME = 'Erased customer';

export function toCustomerView(c: CustomerEntity): CustomerView {
  return {
    id: c.id,
    code: customerCode(c.seq),
    name: c.name,
    phone: c.phone,
    phoneNormalized: c.phoneNormalized,
    altPhone: c.altPhone,
    email: c.email,
    dateOfBirth: c.dateOfBirth,
    address: c.deliveryAddress,
    notes: c.notes,
    status: c.status,
    marketingConsent: c.marketingConsent,
    consentChangedAt: c.consentChangedAt?.toISOString() ?? null,
    preferredChannel: c.preferredChannel,
    source: c.source,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/**
 * Customer records in the back office. Customers belong to the whole tenant
 * (every branch shares them); staff limited to one branch only see purchases
 * made in their branch.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: TenantContext, q: ListCustomersQueryDto) {
    const tenant = await this.tenant(ctx);
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const params: unknown[] = [ctx.tenantId];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const branchFilter = ctx.branchId ? ` AND "branchId" = ${p(ctx.branchId)}` : '';
    const where: string[] = ['c."tenantId" = $1'];
    const status = q.status ?? CustomerStatus.Active;
    if (status !== 'ALL') where.push(`c."status" = ${p(status)}`);
    else where.push(`c."status" <> 'ERASED'`);
    if (q.marketingConsent) where.push(`c."marketingConsent" = ${p(q.marketingConsent === 'true')}`);
    if (q.minOrders) where.push(`coalesce(s."orders", 0) >= ${p(q.minOrders)}`);
    if (q.segment) where.push(`${p(q.segment.toUpperCase())} = ANY(coalesce(g.segments, '{}'))`);
    const search = q.search?.trim();
    if (search) {
      const ors = [`lower(c."name") LIKE ${p(`%${search.toLowerCase()}%`)}`, `lower(coalesce(c."email", '')) LIKE ${p(`%${search.toLowerCase()}%`)}`];
      const phoneKey = customerPhoneSearchKey(search, tenant.countryCode);
      if (phoneKey.length >= 3) ors.push(`c."phoneNormalized" LIKE ${p(`${phoneKey}%`)}`);
      const code = /^c?0*(\d{1,9})$/i.exec(search);
      if (code) ors.push(`c."seq" = ${p(Number(code[1]))}`);
      where.push(`(${ors.join(' OR ')})`);
    }
    const sort = SORT_SQL[q.sort ?? 'name'];
    const dir = (q.order ?? (q.sort && q.sort !== 'name' && q.sort !== 'code' ? 'DESC' : 'ASC')).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    const rows = (await this.dataSource.query(
      `WITH s AS (
         SELECT "customerId", count(*)::int AS "orders", sum("totalMinor")::bigint AS "spend", max(coalesce("paidAt", "openedAt")) AS "lastAt"
           FROM sales_order
          WHERE "tenantId" = $1 AND "status" = 'PAID' AND "customerId" IS NOT NULL${branchFilter}
          GROUP BY "customerId")
       SELECT c.*, coalesce(s."orders", 0) AS "orders", coalesce(s."spend", 0) AS "spend", s."lastAt", coalesce(g.segments, '{}') AS "segments", count(*) OVER () AS "total"
         FROM customer c LEFT JOIN s ON s."customerId" = c.id LEFT JOIN customer_stats g ON g."customerId" = c.id
        WHERE ${where.join(' AND ')}
        ORDER BY ${sort} ${dir} NULLS LAST, c."seq" ASC
        LIMIT ${p(limit)} OFFSET ${p((page - 1) * limit)}`,
      params,
    )) as (Record<string, unknown> & { orders: number; spend: string; lastAt: Date | null; segments: string[]; total: string })[];
    const total = Number(rows[0]?.total ?? 0);
    const repo = this.dataSource.getRepository(CustomerEntity);
    const data: CustomerListRow[] = rows.map((r) => ({
      ...toCustomerView(repo.create(r as Partial<CustomerEntity>)),
      orders: Number(r.orders),
      totalSpendMinor: Number(r.spend),
      lastPurchaseAt: r.lastAt ? new Date(r.lastAt).toISOString() : null,
      segments: r.segments ?? [],
    }));
    return { data, total, page, limit, totalPages: total > 0 ? Math.ceil(total / limit) : 0 };
  }

  /**
   * Figures for the customer dashboard. "Active" = bought in the last
   * `activeDays` days; "repeat" = two or more paid orders ever; retention =
   * of the customers who bought in the period before, how many bought again
   * in this period. Only paid orders count.
   */
  async summary(ctx: TenantContext, days = 30, activeDays = 90) {
    const params: unknown[] = [ctx.tenantId, days, activeDays];
    const branch = ctx.branchId ? ` AND "branchId" = $4` : '';
    if (ctx.branchId) params.push(ctx.branchId);
    const [r] = (await this.dataSource.query(
      `WITH paid AS (
         SELECT "customerId", coalesce("paidAt", "openedAt") AS at, "totalMinor"
           FROM sales_order WHERE "tenantId" = $1 AND "status" = 'PAID'${branch}),
       known AS (SELECT * FROM paid WHERE "customerId" IS NOT NULL),
       per AS (SELECT "customerId", count(*) AS n, sum("totalMinor") AS spend, max(at) AS last FROM known GROUP BY 1),
       prev AS (SELECT DISTINCT "customerId" FROM known WHERE at >= now() - make_interval(days => $2 * 2) AND at < now() - make_interval(days => $2)),
       cur AS (SELECT DISTINCT "customerId" FROM known WHERE at >= now() - make_interval(days => $2))
       SELECT
         (SELECT count(*) FROM customer WHERE "tenantId" = $1 AND "status" <> 'ERASED')::int AS "total",
         (SELECT count(*) FROM customer WHERE "tenantId" = $1 AND "status" <> 'ERASED' AND "createdAt" >= now() - make_interval(days => $2))::int AS "new",
         (SELECT count(*) FROM customer WHERE "tenantId" = $1 AND "status" = 'INACTIVE')::int AS "deactivated",
         (SELECT count(*) FROM customer WHERE "tenantId" = $1 AND "status" = 'ACTIVE' AND "marketingConsent")::int AS "consenting",
         (SELECT count(*) FROM per p JOIN customer c ON c.id = p."customerId" WHERE c."status" = 'ACTIVE' AND p.last >= now() - make_interval(days => $3))::int AS "active",
         (SELECT count(*) FROM per WHERE n >= 2)::int AS "repeat",
         (SELECT count(*) FROM per)::int AS "buyers",
         (SELECT coalesce(sum(spend), 0) FROM per)::bigint AS "spend",
         (SELECT coalesce(sum(n), 0) FROM per)::int AS "purchases",
         (SELECT count(*) FROM prev)::int AS "prev",
         (SELECT count(*) FROM prev WHERE "customerId" IN (SELECT "customerId" FROM cur))::int AS "kept",
         (SELECT count(*) FROM paid WHERE at >= now() - make_interval(days => $2))::int AS "periodOrders",
         (SELECT count(*) FROM known WHERE at >= now() - make_interval(days => $2))::int AS "periodKnownOrders",
         (SELECT coalesce(sum("totalMinor"), 0) FROM paid WHERE at >= now() - make_interval(days => $2))::bigint AS "periodSales",
         (SELECT coalesce(sum("totalMinor"), 0) FROM known WHERE at >= now() - make_interval(days => $2))::bigint AS "periodKnownSales"`,
      params,
    )) as Record<string, number | string>[];
    const n = (k: string) => Number(r![k] ?? 0);
    const activeStatus = n('total') - n('deactivated');
    return {
      days,
      activeDays,
      totalCustomers: n('total'),
      newCustomers: n('new'),
      activeCustomers: n('active'),
      /** Saved, not deactivated, but no purchase in the active window (or never). */
      inactiveCustomers: Math.max(0, activeStatus - n('active')),
      deactivatedCustomers: n('deactivated'),
      repeatCustomers: n('repeat'),
      customersWithPurchases: n('buyers'),
      marketingConsent: n('consenting'),
      totalPurchases: n('purchases'),
      totalSpendMinor: n('spend'),
      averageSpendPerCustomerMinor: n('buyers') ? Math.round(n('spend') / n('buyers')) : 0,
      averageOrderMinor: n('purchases') ? Math.round(n('spend') / n('purchases')) : 0,
      retention: { previousPeriodCustomers: n('prev'), returned: n('kept'), percent: n('prev') ? Math.round((n('kept') / n('prev')) * 1000) / 10 : null },
      period: {
        orders: n('periodOrders'),
        knownCustomerOrders: n('periodKnownOrders'),
        salesMinor: n('periodSales'),
        knownCustomerSalesMinor: n('periodKnownSales'),
      },
    };
  }

  /** Exact phone match, for "is this customer already saved?". */
  async lookup(ctx: TenantContext, phone: string): Promise<CustomerView | null> {
    const tenant = await this.tenant(ctx);
    const phoneNormalized = normalisePhoneOrThrow(phone, tenant.countryCode);
    const row = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, phoneNormalized } });
    return row ? toCustomerView(row) : null;
  }

  async get(ctx: TenantContext, id: string) {
    const customer = await this.find(ctx, id);
    const orders = await this.ordersOf(ctx, id);
    const purchases = await this.toPurchases(ctx, orders);
    const stats = purchaseStats(purchases);
    const paid = purchases.filter((o) => o.status === 'PAID');
    const categoryOf = await this.categoriesFor(ctx, paid);
    const favouriteCategories = rankItems(paid, (l) => categoryOf.get(l.productId) ?? null);
    // Groups come from the last refresh (after each order and nightly), with their names for display.
    const g = await this.dataSource.getRepository(CustomerStatsEntity).findOne({ where: { tenantId: ctx.tenantId, customerId: id }, select: { segments: true, computedAt: true } });
    const keys = g?.segments ?? [];
    const named = keys.length ? await this.dataSource.getRepository(CustomerSegmentEntity).find({ where: { tenantId: ctx.tenantId, key: In(keys) } }) : [];
    const segments = keys.map((k) => ({ key: k, name: named.find((s) => s.key === k)?.name ?? k }));
    return { customer: toCustomerView(customer), stats: { ...stats, favouriteCategories }, segments, segmentsComputedAt: g?.computedAt?.toISOString() ?? null };
  }

  /** Purchase history, newest first. Every status is listed, so a manager sees refunds and voids too. */
  async orders(ctx: TenantContext, id: string, q: CustomerOrdersQueryDto) {
    await this.find(ctx, id);
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const [rows, total] = await this.dataSource.getRepository(SalesOrderEntity).findAndCount({
      where: { tenantId: ctx.tenantId, customerId: id, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
      order: { openedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const branches = await this.branchNames(ctx, rows.map((r) => r.branchId));
    return {
      data: rows.map((o) => ({
        id: o.id,
        receiptNo: o.receiptNo,
        branchName: branches.get(o.branchId) ?? '',
        status: o.status,
        channel: o.channel,
        businessDate: o.businessDate,
        at: (o.paidAt ?? o.openedAt).toISOString(),
        discountMinor: o.discountMinor,
        totalMinor: o.totalMinor,
        countsAsPurchase: o.status === 'PAID',
        items: o.snapshot.lines
          .filter((l) => !l.voidedAt)
          .map((l) => ({
            name: l.variantName ? `${l.name} (${l.variantName})` : l.name,
            quantity: l.quantity,
            unitPriceMinor: l.unitPriceMinor,
            discountMinor: l.lineDiscountMinor,
          })),
      })),
      total,
      page,
      limit,
      totalPages: total > 0 ? Math.ceil(total / limit) : 0,
    };
  }

  async create(ctx: TenantContext, dto: CreateCustomerDto): Promise<CustomerView> {
    const tenant = await this.tenant(ctx);
    const phoneNormalized = normalisePhoneOrThrow(dto.phone, tenant.countryCode);
    try {
      return await this.dataSource.transaction(async (m) => {
        const existing = await m.findOne(CustomerEntity, { where: { tenantId: ctx.tenantId, phoneNormalized } });
        if (existing) throw this.duplicate(existing);
        const row = m.create(CustomerEntity, {
          tenantId: ctx.tenantId,
          seq: await nextCustomerSeq(m, ctx.tenantId),
          name: dto.name.trim(),
          phone: dto.phone.trim(),
          phoneNormalized,
          status: CustomerStatus.Active,
          source: 'BACK_OFFICE',
          marketingConsent: false,
        });
        this.applyFields(ctx, row, dto, tenant.countryCode);
        const saved = await m.save(row);
        await this.audit.record(ctx, { action: 'customer.create', entityType: 'customer', entityId: saved.id, detail: { marketingConsent: saved.marketingConsent } }, m);
        return toCustomerView(saved);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('A customer with this phone number is already saved.');
      throw error;
    }
  }

  async update(ctx: TenantContext, id: string, dto: UpdateCustomerDto): Promise<CustomerView> {
    const tenant = await this.tenant(ctx);
    try {
      return await this.dataSource.transaction(async (m) => {
        const row = await this.find(ctx, id, m, true);
        if (row.status === CustomerStatus.Erased) throw new BadRequestException('This customer was erased and cannot be changed.');
        const changed: string[] = [];
        if (dto.name !== undefined && dto.name.trim() !== row.name) {
          row.name = dto.name.trim();
          changed.push('name');
        }
        if (dto.phone !== undefined) {
          const phoneNormalized = normalisePhoneOrThrow(dto.phone, tenant.countryCode);
          if (phoneNormalized !== row.phoneNormalized) {
            const other = await m.findOne(CustomerEntity, { where: { tenantId: ctx.tenantId, phoneNormalized } });
            if (other) throw this.duplicate(other);
            row.phoneNormalized = phoneNormalized;
          }
          if (dto.phone.trim() !== row.phone) changed.push('phone');
          row.phone = dto.phone.trim();
        }
        if (dto.status !== undefined && dto.status !== row.status) {
          row.status = dto.status;
          changed.push('status');
        }
        changed.push(...this.applyFields(ctx, row, dto, tenant.countryCode));
        const saved = await m.save(row);
        if (changed.length) {
          await this.audit.record(ctx, { action: 'customer.update', entityType: 'customer', entityId: id, detail: { fields: changed, status: saved.status, marketingConsent: saved.marketingConsent } }, m);
        }
        return toCustomerView(saved);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('A customer with this phone number is already saved.');
      throw error;
    }
  }

  /**
   * Removes a customer's personal data on their request. The customer and
   * their sales stay (so totals and tax records are unchanged), but the name,
   * phone, e-mail, birthday, address and notes are gone for good.
   * Only OWNER and ADMIN may do this.
   */
  async erase(ctx: TenantContext, id: string): Promise<CustomerView> {
    if (ctx.role !== StaffRole.OWNER && ctx.role !== StaffRole.ADMIN) throw new ForbiddenException('Only an owner or admin can erase a customer');
    return this.dataSource.transaction(async (m) => {
      const row = await this.find(ctx, id, m, true);
      if (row.status === CustomerStatus.Erased) return toCustomerView(row);
      Object.assign(row, {
        name: ERASED_NAME,
        phone: '',
        phoneNormalized: `E${row.seq}`,
        altPhone: null,
        email: null,
        dateOfBirth: null,
        deliveryAddress: null,
        notes: null,
        marketingConsent: false,
        consentChangedAt: new Date(),
        consentChangedBy: ctx.staffMemberId,
        preferredChannel: null,
        status: CustomerStatus.Erased,
        erasedAt: new Date(),
      });
      const saved = await m.save(row);
      // The order copies the tills sent still hold the name and phone: clear them too.
      await m.query(
        `UPDATE sales_order SET "customerName" = NULL,
                "snapshot" = jsonb_set(jsonb_set("snapshot", '{customerName}', 'null'), '{customerPhone}', 'null')
          WHERE "tenantId" = $1 AND "customerId" = $2`,
        [ctx.tenantId, id],
      );
      await this.audit.record(ctx, { action: 'customer.erase', entityType: 'customer', entityId: id }, m);
      return toCustomerView(saved);
    });
  }

  async history(ctx: TenantContext, id: string) {
    await this.find(ctx, id);
    const rows = await this.audit.list(ctx, 'customer', id);
    return rows.map((r) => ({ action: r.action, at: r.createdAt.toISOString(), staffMemberId: r.staffMemberId, terminalId: r.terminalId, detail: r.detail }));
  }

  /** Sets the optional fields given; returns the names of those that changed. */
  private applyFields(ctx: TenantContext, row: CustomerEntity, dto: CreateCustomerDto | UpdateCustomerDto, countryCode: string): string[] {
    const changed: string[] = [];
    const set = <K extends keyof CustomerEntity>(key: K, value: CustomerEntity[K] | undefined, label: string = key as string) => {
      if (value === undefined || value === row[key]) return;
      row[key] = value;
      changed.push(label);
    };
    if (dto.altPhone !== undefined) {
      const alt = dto.altPhone?.trim() || null;
      if (alt) normalisePhoneOrThrow(alt, countryCode);
      set('altPhone', alt);
    }
    if (dto.email !== undefined) set('email', cleanEmail(dto.email));
    if (dto.dateOfBirth !== undefined) {
      const dob = dto.dateOfBirth || null;
      if (dob && (dob > new Date().toISOString().slice(0, 10) || dob < '1900-01-01')) throw new BadRequestException('Enter a real date of birth.');
      set('dateOfBirth', dob);
    }
    if (dto.address !== undefined) set('deliveryAddress', dto.address?.trim() || null, 'address');
    if (dto.notes !== undefined) set('notes', dto.notes?.trim() || null);
    if (dto.preferredChannel !== undefined) set('preferredChannel', dto.preferredChannel);
    if (dto.marketingConsent !== undefined && dto.marketingConsent !== row.marketingConsent) {
      row.marketingConsent = dto.marketingConsent;
      row.consentChangedAt = new Date();
      row.consentChangedBy = ctx.staffMemberId;
      changed.push('marketingConsent');
    }
    return changed;
  }

  private duplicate(existing: CustomerEntity) {
    return new ConflictException(`This phone number is already saved for ${existing.name} (${customerCode(existing.seq)}).`);
  }

  private async find(ctx: TenantContext, id: string, m: EntityManager = this.dataSource.manager, lock = false): Promise<CustomerEntity> {
    const row = await m.findOne(CustomerEntity, { where: { tenantId: ctx.tenantId, id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!row) throw new NotFoundException('Customer not found');
    return row;
  }

  private tenant(ctx: TenantContext) {
    return this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
  }

  private ordersOf(ctx: TenantContext, customerId: string) {
    return this.dataSource.getRepository(SalesOrderEntity).find({
      where: { tenantId: ctx.tenantId, customerId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
    });
  }

  /** Orders in the shape purchaseStats() reads, with times in each branch's time zone. */
  async toPurchases(ctx: TenantContext, orders: SalesOrderEntity[]): Promise<PurchaseOrder[]> {
    const tenant = await this.tenant(ctx);
    const branchIds = [...new Set(orders.map((o) => o.branchId))];
    const branches = branchIds.length ? await this.dataSource.getRepository(BranchEntity).find({ where: { tenantId: ctx.tenantId, id: In(branchIds) } }) : [];
    const tz = new Map(branches.map((b) => [b.id, b.timeZone ?? tenant.timeZone]));
    return orders.map((o) => {
      const at = o.paidAt ?? o.openedAt;
      return {
        status: o.status,
        totalMinor: o.totalMinor,
        discountMinor: o.discountMinor,
        businessDate: o.businessDate,
        at,
        ...localHourAndWeekday(at, tz.get(o.branchId) ?? tenant.timeZone),
        lines: o.snapshot.lines,
      };
    });
  }

  private async categoriesFor(ctx: TenantContext, orders: PurchaseOrder[]): Promise<Map<string, { id: string; name: string }>> {
    const productIds = [...new Set(orders.flatMap((o) => o.lines.map((l) => l.productId)))];
    if (productIds.length === 0) return new Map();
    const products = await this.dataSource.getRepository(ProductEntity).find({ where: { tenantId: ctx.tenantId, id: In(productIds) }, select: { id: true, categoryId: true } });
    const categories = await this.dataSource.getRepository(MenuCategoryEntity).find({ where: { tenantId: ctx.tenantId, id: In([...new Set(products.map((p) => p.categoryId))]) } });
    const names = new Map(categories.map((c) => [c.id, c.name]));
    return new Map(products.map((p) => [p.id, { id: p.categoryId, name: names.get(p.categoryId) ?? 'Other' }]));
  }

  private async branchNames(ctx: TenantContext, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.dataSource.getRepository(BranchEntity).find({ where: { tenantId: ctx.tenantId, id: In(unique) } });
    return new Map(rows.map((b) => [b.id, b.name]));
  }
}
