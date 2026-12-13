import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CouponEntity } from './entities/coupon.entity.js';
import { CouponsService } from './coupons.service.js';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import {
  evaluatePromotions,
  localMoment,
  promotionProblems,
  PromotionStatus,
  rewardPriceKey,
  type PromotionDefinition,
  type PromotionLine,
  type PromotionReward,
  type PromotionTarget,
  type PromotionUsage,
} from '@dineflow/promotion-core';
import { calculateOrder } from '@dineflow/tax-core';
import { FeatureKey, Permission, PRODUCT_ITSELF } from '@dineflow/shared-types';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { AuditService } from '../audit/audit.service.js';
import { TaxPackService } from '../catalog/tax/tax-pack.service.js';
import { BranchProductEntity } from '../catalog/entities/branch-product.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { RolePermissionsEntity } from '../tenancy/entities/role-permissions.entity.js';
import { permissionsOf } from '../tenancy/context/permission.guard.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { PromotionEntity } from './entities/promotion.entity.js';
import { RedemptionStatus } from './entities/promotion-redemption.entity.js';
import { PromotionRevisionEntity } from './entities/promotion-revision.entity.js';
import type { ListPromotionsQueryDto, PreviewPromotionDto, PromotionInputDto } from './promotions.dto.js';

/** The rule fields a manager edits (everything the engine reads, plus the description). */
const RULE_FIELDS = [
  'name',
  'description',
  'type',
  'priority',
  'stacking',
  'branchIds',
  'startsOn',
  'endsOn',
  'startTime',
  'endTime',
  'days',
  'minOrderMinor',
  'customerIds',
  'segments',
  'firstPurchaseOnly',
  'loyaltyMembersOnly',
  'loyaltyTiers',
  'couponCode',
  'uniqueCoupons',
  'maxRedemptions',
  'maxPerCustomer',
  'budgetMinor',
  'reward',
] as const;

/** The engine's view of a stored promotion. */
export function toDefinition(p: PromotionEntity): PromotionDefinition {
  return {
    id: p.id,
    version: p.version,
    name: p.name,
    type: p.type,
    priority: p.priority,
    stacking: p.stacking,
    branchIds: p.branchIds,
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    startTime: p.startTime,
    endTime: p.endTime,
    days: p.days,
    minOrderMinor: p.minOrderMinor,
    customerIds: p.customerIds,
    segments: p.segments,
    firstPurchaseOnly: p.firstPurchaseOnly,
    loyaltyMembersOnly: p.loyaltyMembersOnly,
    loyaltyTiers: p.loyaltyTiers ?? [],
    couponCode: p.couponCode,
    uniqueCoupons: p.uniqueCoupons,
    maxRedemptions: p.maxRedemptions,
    maxPerCustomer: p.maxPerCustomer,
    budgetMinor: p.budgetMinor,
    reward: p.reward,
  };
}

function cleanInput(dto: PromotionInputDto) {
  const blankToNull = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  return {
    name: dto.name.trim(),
    description: blankToNull(dto.description),
    type: dto.type,
    priority: dto.priority,
    stacking: dto.stacking,
    branchIds: [...new Set(dto.branchIds)].sort(),
    startsOn: dto.startsOn || null,
    endsOn: dto.endsOn || null,
    startTime: dto.startTime || null,
    endTime: dto.endTime || null,
    days: [...new Set(dto.days)].sort((a, b) => a - b),
    minOrderMinor: dto.minOrderMinor ?? null,
    customerIds: [...new Set(dto.customerIds)].sort(),
    segments: [...new Set(dto.segments.map((s) => s.trim().toUpperCase()).filter(Boolean))].sort(),
    firstPurchaseOnly: dto.firstPurchaseOnly,
    loyaltyMembersOnly: dto.loyaltyMembersOnly,
    loyaltyTiers: [...new Set((dto.loyaltyTiers ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean))].sort(),
    couponCode: blankToNull(dto.couponCode)?.toUpperCase() ?? null,
    uniqueCoupons: dto.uniqueCoupons ?? false,
    maxRedemptions: dto.maxRedemptions ?? null,
    maxPerCustomer: dto.maxPerCustomer ?? null,
    budgetMinor: dto.budgetMinor ?? null,
    reward: cleanReward(dto.reward),
  };
}

/** Keeps only the reward fields the engine knows, so nothing else is stored. */
function cleanReward(r: PromotionReward): PromotionReward {
  const targets = (list: unknown): PromotionTarget[] =>
    Array.isArray(list)
      ? list.map((t: PromotionTarget) => ({
          ...(t?.productId ? { productId: String(t.productId) } : {}),
          ...(t?.variantId ? { variantId: String(t.variantId) } : {}),
          ...(t?.categoryId ? { categoryId: String(t.categoryId) } : {}),
        }))
      : (list as PromotionTarget[]);
  const num = (n: unknown) => (n === null || n === undefined || n === '' ? null : (n as number));
  if (!r || typeof r !== 'object') return r;
  if (r.kind === 'DISCOUNT') return { kind: 'DISCOUNT', scope: r.scope, targets: r.scope === 'ORDER' ? [] : targets(r.targets), percentBp: num(r.percentBp), amountMinor: num(r.amountMinor), minQuantity: num(r.minQuantity) };
  if (r.kind === 'BUY_GET')
    return {
      kind: 'BUY_GET',
      buy: targets(r.buy),
      buyQuantity: r.buyQuantity,
      get: targets(r.get),
      getQuantity: r.getQuantity,
      percentBp: num(r.percentBp),
      priceMinor: num(r.priceMinor),
      addAutomatically: !!r.addAutomatically,
      maxPerOrder: num(r.maxPerOrder),
    };
  if (r.kind === 'COMBO')
    return {
      kind: 'COMBO',
      components: Array.isArray(r.components) ? r.components.map((c) => ({ targets: targets(c?.targets), quantity: c?.quantity })) : r.components,
      priceMinor: r.priceMinor,
      maxPerOrder: num(r.maxPerOrder),
    };
  return r;
}

/** JSON with object keys sorted, so values from jsonb (which reorders keys) compare equal. Null and missing count the same. */
function stableJson(v: unknown): string {
  if (v === undefined || v === null) return 'null';
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && o[k] !== null)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

const allTargets = (r: PromotionReward): PromotionTarget[] =>
  r.kind === 'DISCOUNT' ? r.targets : r.kind === 'BUY_GET' ? [...r.buy, ...r.get] : r.components.flatMap((c) => c.targets);

/**
 * Promotions in the back office: create and edit (always as a draft), send
 * for approval, approve or reject, pause, end and archive. Each step is
 * written to the audit log. Only an approved, ACTIVE promotion reaches the
 * tills, and the version approved is kept for checking orders later.
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly packs: TaxPackService,
    private readonly intelligence: CustomerIntelligenceService,
    private readonly coupons: CouponsService,
    private readonly entitlements: EntitlementsService,
    private readonly loyalty: LoyaltyService,
  ) {}

  private repo(m: EntityManager = this.dataSource.manager) {
    return m.getRepository(PromotionEntity);
  }

  private async today(tenantId: string): Promise<string> {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    return localMoment(new Date(), tenant.timeZone).date;
  }

  /** Branch staff only see and change promotions that run only in their branch. */
  private visibleTo(ctx: TenantContext, p: PromotionEntity): boolean {
    return !ctx.branchId || (p.branchIds.length === 1 && p.branchIds[0] === ctx.branchId);
  }

  private async load(ctx: TenantContext, id: string, m?: EntityManager, lock = false): Promise<PromotionEntity> {
    const p = await this.repo(m).findOne({ where: { id, tenantId: ctx.tenantId }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!p || !this.visibleTo(ctx, p)) throw new NotFoundException('Promotion not found');
    return p;
  }

  async list(ctx: TenantContext, q: ListPromotionsQueryDto) {
    const today = await this.today(ctx.tenantId);
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const qb = this.repo().createQueryBuilder('p').where('p.tenantId = :t', { t: ctx.tenantId });
    const status = q.status ?? 'ALL';
    if (status === 'ARCHIVED') qb.andWhere('p.archivedAt IS NOT NULL');
    else qb.andWhere('p.archivedAt IS NULL');
    if (status === 'EXPIRED') qb.andWhere(`p.status IN ('ACTIVE', 'PAUSED') AND p.endsOn < :today`, { today });
    else if (status !== 'ALL' && status !== 'ARCHIVED') qb.andWhere('p.status = :s', { s: status });
    if (q.search?.trim()) qb.andWhere('(lower(p.name) LIKE :q OR p.couponCode = :code)', { q: `%${q.search.trim().toLowerCase()}%`, code: q.search.trim().toUpperCase() });
    if (ctx.branchId) qb.andWhere(':b = ALL(p.branchIds) AND cardinality(p.branchIds) = 1', { b: ctx.branchId });
    qb.orderBy('p.updatedAt', 'DESC').addOrderBy('p.id', 'ASC').skip((page - 1) * limit).take(limit);
    const [rows, total] = await qb.getManyAndCount();
    const usage = await this.usage(ctx.tenantId, rows.map((r) => r.id));
    return {
      total,
      page,
      limit,
      items: rows.map((p) => ({ ...this.view(p, today), usage: usage.get(p.id) ?? { redemptions: 0, discountMinor: 0 } })),
    };
  }

  /** Counts for the promotion dashboard. */
  async summary(ctx: TenantContext) {
    const today = await this.today(ctx.tenantId);
    const rows: { status: string; expired: boolean; n: string }[] = await this.dataSource.query(
      `SELECT status, ("endsOn" IS NOT NULL AND "endsOn" < $2) AS expired, count(*) AS n
         FROM promotion WHERE "tenantId" = $1 AND "archivedAt" IS NULL GROUP BY 1, 2`,
      [ctx.tenantId, today],
    );
    const count = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).reduce((s, r) => s + Number(r.n), 0);
    const [used] = (await this.dataSource.query(
      `SELECT count(*) AS n, coalesce(sum("discountMinor"), 0) AS d FROM promotion_redemption WHERE "tenantId" = $1 AND status = 'VALID'`,
      [ctx.tenantId],
    )) as { n: string; d: string }[];
    return {
      total: count(() => true),
      active: count((r) => r.status === 'ACTIVE' && !r.expired),
      pendingApproval: count((r) => r.status === 'PENDING_APPROVAL'),
      drafts: count((r) => r.status === 'DRAFT'),
      expired: count((r) => (r.status === 'ACTIVE' || r.status === 'PAUSED') && r.expired) + count((r) => r.status === 'ENDED'),
      redemptions: Number(used?.n ?? 0),
      discountMinor: Number(used?.d ?? 0),
    };
  }

  async get(ctx: TenantContext, id: string) {
    const p = await this.load(ctx, id);
    const today = await this.today(ctx.tenantId);
    const [usage, revisions, history, names] = await Promise.all([
      this.usage(ctx.tenantId, [id]),
      this.dataSource.getRepository(PromotionRevisionEntity).find({ where: { tenantId: ctx.tenantId, promotionId: id }, order: { version: 'DESC' }, take: 20 }),
      this.audit.list(ctx, 'promotion', id),
      this.names(ctx.tenantId, p),
    ]);
    return {
      ...this.view(p, today),
      usage: usage.get(id) ?? { redemptions: 0, discountMinor: 0 },
      revisions: revisions.map((r) => ({ version: r.version, approvedBy: r.approvedBy, approvedAt: r.createdAt })),
      history: history.map((h) => ({ action: h.action, at: h.createdAt, staffMemberId: h.staffMemberId, detail: h.detail })),
      names,
    };
  }

  async create(ctx: TenantContext, dto: PromotionInputDto) {
    const input = cleanInput(dto);
    await this.check(ctx, input);
    return this.dataSource.transaction(async (m) => {
      await this.assertCouponFree(m, ctx.tenantId, input.couponCode, null);
      const saved = await this.repo(m).save(this.repo(m).create({ ...input, tenantId: ctx.tenantId, status: PromotionStatus.Draft, version: 1, createdBy: ctx.staffMemberId }));
      await this.audit.record(ctx, { action: 'promotion.created', entityType: 'promotion', entityId: saved.id, detail: { name: saved.name, type: saved.type } }, m);
      return this.view(saved, await this.today(ctx.tenantId));
    });
  }

  /** Any change makes a new version and sends the promotion back to draft: it must be approved again. */
  async update(ctx: TenantContext, id: string, dto: PromotionInputDto) {
    const input = cleanInput(dto);
    await this.check(ctx, input);
    return this.dataSource.transaction(async (m) => {
      const p = await this.load(ctx, id, m, true);
      if (p.archivedAt || p.status === PromotionStatus.Ended) throw new ConflictException('An ended or archived promotion cannot be changed. Copy it instead.');
      await this.assertCouponFree(m, ctx.tenantId, input.couponCode, id);
      const changed = RULE_FIELDS.filter((f) => stableJson(p[f]) !== stableJson(input[f]));
      if (changed.length === 0) return this.view(p, await this.today(ctx.tenantId));
      const was = p.status;
      Object.assign(p, input, { version: p.version + 1, status: PromotionStatus.Draft, submittedBy: null, submittedAt: null, approvedBy: null, approvedAt: null });
      const saved = await this.repo(m).save(p);
      await this.audit.record(ctx, { action: 'promotion.updated', entityType: 'promotion', entityId: id, detail: { fields: changed, version: saved.version, previousStatus: was } }, m);
      return this.view(saved, await this.today(ctx.tenantId));
    });
  }

  async submit(ctx: TenantContext, id: string) {
    return this.move(ctx, id, [PromotionStatus.Draft], PromotionStatus.PendingApproval, 'promotion.submitted', (p) => {
      p.submittedBy = ctx.staffMemberId;
      p.submittedAt = new Date();
    });
  }

  /** Switches the promotion on. Keeps this exact version for checking orders later. */
  async approve(ctx: TenantContext, id: string) {
    return this.move(ctx, id, [PromotionStatus.PendingApproval], PromotionStatus.Active, 'promotion.approved', async (p, m) => {
      const problems = promotionProblems(toDefinition(p));
      if (problems.length) throw new BadRequestException(problems.join('. '));
      p.approvedBy = ctx.staffMemberId;
      p.approvedAt = new Date();
      const revisions = m.getRepository(PromotionRevisionEntity);
      const existing = await revisions.findOne({ where: { promotionId: p.id, version: p.version } });
      if (!existing) await revisions.save(revisions.create({ tenantId: p.tenantId, promotionId: p.id, version: p.version, definition: toDefinition(p), approvedBy: ctx.staffMemberId }));
    });
  }

  async reject(ctx: TenantContext, id: string, reason: string) {
    return this.move(ctx, id, [PromotionStatus.PendingApproval], PromotionStatus.Draft, 'promotion.rejected', (p) => {
      p.submittedBy = null;
      p.submittedAt = null;
    }, { reason: reason.trim() });
  }

  async pause(ctx: TenantContext, id: string) {
    return this.move(ctx, id, [PromotionStatus.Active], PromotionStatus.Paused, 'promotion.paused');
  }

  /** Back on with the version that was approved; needs approval rights. */
  async resume(ctx: TenantContext, id: string) {
    return this.move(ctx, id, [PromotionStatus.Paused], PromotionStatus.Active, 'promotion.resumed', (p) => {
      if (!p.approvedAt) throw new ConflictException('This promotion was never approved');
    });
  }

  async end(ctx: TenantContext, id: string) {
    return this.move(ctx, id, [PromotionStatus.Active, PromotionStatus.Paused, PromotionStatus.Draft, PromotionStatus.PendingApproval], PromotionStatus.Ended, 'promotion.ended');
  }

  /** Hides it from lists. Kept for old orders and reports. Running promotions must be ended first. */
  async archive(ctx: TenantContext, id: string) {
    return this.dataSource.transaction(async (m) => {
      const p = await this.load(ctx, id, m, true);
      if (p.archivedAt) return { ok: true };
      if (p.status === PromotionStatus.Active || p.status === PromotionStatus.PendingApproval) throw new ConflictException('End or pause the promotion before archiving it');
      p.archivedAt = new Date();
      await this.repo(m).save(p);
      await this.audit.record(ctx, { action: 'promotion.archived', entityType: 'promotion', entityId: id }, m);
      return { ok: true };
    });
  }

  private async move(
    ctx: TenantContext,
    id: string,
    from: PromotionStatus[],
    to: PromotionStatus,
    action: string,
    also?: (p: PromotionEntity, m: EntityManager) => void | Promise<void>,
    detail: Record<string, unknown> = {},
  ) {
    return this.dataSource.transaction(async (m) => {
      const p = await this.load(ctx, id, m, true);
      if (p.archivedAt) throw new ConflictException('This promotion is archived');
      if (!from.includes(p.status)) throw new ConflictException(`A ${p.status.toLowerCase().replace('_', ' ')} promotion cannot be ${to === 'ACTIVE' ? 'switched on' : 'moved to ' + to.toLowerCase().replace('_', ' ')} here`);
      await also?.(p, m);
      const previous = p.status;
      p.status = to;
      const saved = await this.repo(m).save(p);
      await this.audit.record(ctx, { action, entityType: 'promotion', entityId: id, detail: { from: previous, to, version: p.version, ...detail } }, m);
      return this.view(saved, await this.today(ctx.tenantId));
    });
  }

  /**
   * Tries a promotion (saved or not) on a sample order and shows what the till
   * would do, with tax worked out by the tax engine. Nothing is saved.
   */
  async preview(ctx: TenantContext, dto: PreviewPromotionDto) {
    const input = cleanInput(dto.promotion);
    const problems = promotionProblems({ id: 'preview', version: 0, ...input });
    if (problems.length) throw new BadRequestException(problems);
    const tenantId = ctx.tenantId;
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    const branch = dto.branchId
      ? await this.dataSource.getRepository(BranchEntity).findOne({ where: { id: dto.branchId, tenantId } })
      : await this.dataSource.getRepository(BranchEntity).findOne({ where: { tenantId }, order: { createdAt: 'ASC' } });
    if (!branch || (ctx.branchId && branch.id !== ctx.branchId)) throw new BadRequestException('Choose one of your branches');
    const pack = await this.packs.packForTenant(tenantId);

    // Prices of the sample items and of any item the promotion could add free.
    const rewardIds = allTargets(input.reward).map((t) => t.productId).filter((x): x is string => !!x);
    const productIds = [...new Set([...dto.lines.map((l) => l.productId), ...rewardIds])];
    const products = new Map((await this.dataSource.getRepository(ProductEntity).find({ where: { tenantId, id: In(productIds), archivedAt: IsNull() } })).map((p) => [p.id, p]));
    const variants = new Map(
      (productIds.length ? await this.dataSource.getRepository(ProductVariantEntity).find({ where: { tenantId, productId: In(productIds), archivedAt: IsNull() } }) : []).map((v) => [v.id, v]),
    );
    const overrides = new Map(
      (productIds.length ? await this.dataSource.getRepository(BranchProductEntity).find({ where: { tenantId, branchId: branch.id, productId: In(productIds) } }) : []).map((o) => [`${o.productId}:${o.variantKey}`, o.priceMinor]),
    );
    const priceOf = (productId: string, variantId: string | null) => {
      const p = products.get(productId)!;
      const v = variantId ? variants.get(variantId) : null;
      return overrides.get(`${productId}:${variantId ?? PRODUCT_ITSELF}`) ?? v?.priceMinor ?? p.priceMinor;
    };
    const lines: (PromotionLine & { name: string })[] = dto.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p) throw new BadRequestException('One of the sample items is not on the menu');
      if (l.variantId && variants.get(l.variantId)?.productId !== p.id) throw new BadRequestException(`Choose a size or type of ${p.name}`);
      const unit = priceOf(p.id, l.variantId ?? null);
      return { id: `s${i + 1}`, name: p.name + (l.variantId ? ` (${variants.get(l.variantId)!.name})` : ''), productId: p.id, variantId: l.variantId ?? null, categoryId: p.categoryId, quantity: l.quantity, unitPriceMinor: unit, baseUnitPriceMinor: unit };
    });
    const rewardPrices: Record<string, number> = {};
    for (const t of allTargets(input.reward)) if (t.productId && products.has(t.productId)) rewardPrices[rewardPriceKey(t.productId, t.variantId)] = priceOf(t.productId, t.variantId ?? null);

    const at = dto.at ? new Date(dto.at) : new Date();
    const moment = localMoment(at, branch.timeZone ?? tenant.timeZone);
    const customer = dto.customerId ? await this.dataSource.getRepository(CustomerEntity).findOne({ where: { id: dto.customerId, tenantId } }) : null;
    if (dto.customerId && !customer) throw new BadRequestException('Customer not found');
    const previousOrders = customer ? await this.dataSource.getRepository(SalesOrderEntity).count({ where: { tenantId, customerId: customer.id, status: 'PAID' } }) : 0;

    const draft: PromotionDefinition = { id: dto.promotionId ?? 'preview', version: 0, ...input };
    const others = dto.withActive ? (await this.repo().find({ where: { tenantId, status: PromotionStatus.Active, archivedAt: IsNull() } })).filter((p) => p.id !== draft.id).map(toDefinition) : [];
    const ids = [draft.id, ...others.map((o) => o.id)];
    const usage = await this.engineUsage(tenantId, ids, customer?.id ?? null);
    const ctxt = { ...moment, branchId: branch.id, customer: customer ? { id: customer.id, segments: await this.intelligence.segmentsOf(tenantId, customer.id), previousOrders, ...(await this.loyalty.promotionFacts(tenantId, customer.id)) } : null, couponCodes: dto.couponCodes ?? [], coupons: await this.coupons.forCheck(this.dataSource.manager, tenantId, dto.couponCodes ?? []), usage };

    // Like the till: add the free items the engine asks for, then work it out again.
    let result = evaluatePromotions([draft, ...others], lines, ctxt, rewardPrices);
    const added: typeof lines = [];
    for (const change of result.rewardLines) {
      if (change.quantity <= 0) continue;
      const p = products.get(change.productId)!;
      const unit = priceOf(p.id, change.variantId);
      added.push({ id: `r${added.length + 1}`, name: p.name, productId: p.id, variantId: change.variantId, categoryId: p.categoryId, quantity: change.quantity, unitPriceMinor: unit, baseUnitPriceMinor: unit, rewardOf: change.promotionId });
    }
    if (added.length) result = evaluatePromotions([draft, ...others], [...lines, ...added], ctxt, rewardPrices);
    const all = [...lines, ...added];
    const tax = calculateOrder(pack, {
      date: moment.date,
      lines: all.map((l) => {
        const p = products.get(l.productId)!;
        return { id: l.id, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, priceMode: p.priceMode, taxCategory: p.taxCategory, lineDiscountMinor: result.lineDiscounts[l.id] ?? 0 };
      }),
      orderDiscount: result.orderDiscountMinor ? { type: 'AMOUNT', amountMinor: result.orderDiscountMinor } : null,
    });
    const names = new Map([[draft.id, draft.name], ...others.map((o) => [o.id, o.name] as [string, string])]);
    return {
      moment: { ...moment, branchId: branch.id, branchName: branch.name },
      lines: all.map((l) => {
        const t = tax.lines.find((x) => x.id === l.id)!;
        return { id: l.id, name: l.name, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, free: !!l.rewardOf, grossMinor: t.grossBeforeDiscountMinor, discountMinor: t.lineDiscountMinor + t.orderDiscountMinor, totalMinor: t.totalMinor };
      }),
      applied: result.applied,
      skipped: result.skipped.map((s) => ({ ...s, name: names.get(s.promotionId) ?? s.promotionId })),
      totals: { grossMinor: tax.lines.reduce((s, l) => s + l.grossBeforeDiscountMinor, 0), discountMinor: tax.discountMinor, taxMinor: tax.taxMinor, totalMinor: tax.totalMinor },
    };
  }

  /** Usage as the engine wants it: total orders, this customer's orders, discount given. */
  async engineUsage(tenantId: string, promotionIds: string[], customerId: string | null): Promise<Record<string, PromotionUsage>> {
    if (promotionIds.length === 0) return {};
    const rows: { promotionId: string; n: string; mine: string; d: string }[] = await this.dataSource.query(
      `SELECT "promotionId", count(*) AS n, count(*) FILTER (WHERE "customerId" = $3) AS mine, coalesce(sum("discountMinor"), 0) AS d
         FROM promotion_redemption WHERE "tenantId" = $1 AND "promotionId" = ANY($2) AND status = $4 GROUP BY 1`,
      [tenantId, promotionIds, customerId, RedemptionStatus.Valid],
    );
    return Object.fromEntries(rows.map((r) => [r.promotionId, { total: Number(r.n), byCustomer: Number(r.mine), discountMinor: Number(r.d) }]));
  }

  private async usage(tenantId: string, ids: string[]): Promise<Map<string, { redemptions: number; discountMinor: number }>> {
    const u = await this.engineUsage(tenantId, ids, null);
    return new Map(Object.entries(u).map(([id, x]) => [id, { redemptions: x.total, discountMinor: x.discountMinor }]));
  }

  /** May this person switch promotions on? (OWNER always; others by the tenant's permission list.) */
  async canApprove(ctx: TenantContext): Promise<boolean> {
    const perms = await permissionsOf(this.dataSource.getRepository(RolePermissionsEntity), ctx.tenantId, ctx.role);
    return perms.includes(Permission.PROMOTION_APPROVE);
  }

  /** Every product, category, branch and customer the promotion names must be this restaurant's own. */
  private async check(ctx: TenantContext, input: ReturnType<typeof cleanInput>) {
    const problems = promotionProblems({ id: 'new', version: 0, ...input });
    if (problems.length) throw new BadRequestException(problems);
    if (ctx.branchId && !(input.branchIds.length === 1 && input.branchIds[0] === ctx.branchId)) {
      throw new ForbiddenException('Branch staff can only make promotions for their own branch');
    }
    const tenantId = ctx.tenantId;
    // Tier benefits need the loyalty tiers module.
    if (input.loyaltyTiers.length) await this.entitlements.assert(tenantId, FeatureKey.LOYALTY_TIERS);
    const targets = allTargets(input.reward);
    const productIds = [...new Set(targets.map((t) => t.productId).filter((x): x is string => !!x))];
    const variantIds = [...new Set(targets.map((t) => t.variantId).filter((x): x is string => !!x))];
    const categoryIds = [...new Set(targets.map((t) => t.categoryId).filter((x): x is string => !!x))];
    const count = async (entity: typeof ProductEntity | typeof MenuCategoryEntity | typeof BranchEntity | typeof CustomerEntity, ids: string[]) =>
      ids.length === 0 ? 0 : this.dataSource.getRepository(entity).count({ where: { tenantId, id: In(ids) } });
    if ((await count(ProductEntity, productIds)) !== productIds.length) throw new BadRequestException('Some chosen products are not on your menu');
    if ((await count(MenuCategoryEntity, categoryIds)) !== categoryIds.length) throw new BadRequestException('Some chosen categories are not on your menu');
    if ((await count(BranchEntity, input.branchIds)) !== input.branchIds.length) throw new BadRequestException('Some chosen branches are not yours');
    if ((await count(CustomerEntity, input.customerIds)) !== input.customerIds.length) throw new BadRequestException('Some chosen customers are not yours');
    if (variantIds.length) {
      const found = await this.dataSource.getRepository(ProductVariantEntity).find({ where: { tenantId, id: In(variantIds) } });
      for (const t of targets) if (t.variantId && found.find((v) => v.id === t.variantId)?.productId !== t.productId) throw new BadRequestException('A chosen size or type does not belong to its product');
    }
    // A free item added automatically must be sold as it is: no size or type to choose.
    if (input.reward.kind === 'BUY_GET' && input.reward.addAutomatically) {
      const t = input.reward.get[0] ?? input.reward.buy[0]!;
      if (!t.variantId) {
        const sizes = await this.dataSource.getRepository(ProductVariantEntity).count({ where: { tenantId, productId: t.productId!, archivedAt: IsNull() } });
        if (sizes > 0) throw new BadRequestException('The free item has sizes or types: choose which one is given');
      }
    }
  }

  private async assertCouponFree(m: EntityManager, tenantId: string, code: string | null, exceptId: string | null) {
    if (!code) return;
    const other = await this.repo(m).findOne({ where: { tenantId, couponCode: code, archivedAt: IsNull() } });
    if (other && other.id !== exceptId) throw new ConflictException(`Coupon code ${code} is already used by "${other.name}"`);
    if (await m.getRepository(CouponEntity).exists({ where: { tenantId, code } })) throw new ConflictException(`Coupon code ${code} is already an issued coupon`);
  }

  /** Names of what the promotion refers to, for showing it. */
  private async names(tenantId: string, p: PromotionEntity) {
    const targets = allTargets(p.reward);
    const ids = (k: 'productId' | 'categoryId' | 'variantId') => [...new Set(targets.map((t) => t[k]).filter((x): x is string => !!x))];
    const map = async <T extends { id: string; name: string }>(rows: Promise<T[]>) => Object.fromEntries((await rows).map((r) => [r.id, r.name]));
    const repo = <E extends object>(e: new () => E) => this.dataSource.getRepository(e);
    const where = (list: string[]) => ({ tenantId, id: In(list.length ? list : ['-']) });
    return {
      products: await map(repo(ProductEntity).find({ where: where(ids('productId')) })),
      variants: await map(repo(ProductVariantEntity).find({ where: where(ids('variantId')) })),
      categories: await map(repo(MenuCategoryEntity).find({ where: where(ids('categoryId')) })),
      branches: await map(repo(BranchEntity).find({ where: where(p.branchIds) })),
      customers: await map(repo(CustomerEntity).find({ where: where(p.customerIds) })),
    };
  }

  private view(p: PromotionEntity, today: string) {
    const expired = !!p.endsOn && p.endsOn < today;
    const upcoming = !!p.startsOn && p.startsOn > today;
    return {
      ...toDefinition(p),
      description: p.description,
      status: p.status,
      /** What staff see: EXPIRED for a running promotion past its end date, SCHEDULED for one not started yet. */
      state: p.archivedAt ? 'ARCHIVED' : (p.status === 'ACTIVE' || p.status === 'PAUSED') && expired ? 'EXPIRED' : p.status === 'ACTIVE' && upcoming ? 'SCHEDULED' : p.status,
      createdBy: p.createdBy,
      submittedBy: p.submittedBy,
      submittedAt: p.submittedAt,
      approvedBy: p.approvedBy,
      approvedAt: p.approvedAt,
      archivedAt: p.archivedAt,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }
}
