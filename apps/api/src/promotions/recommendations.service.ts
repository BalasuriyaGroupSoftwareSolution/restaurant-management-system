import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, MoreThan } from 'typeorm';
import { localMoment } from '@dineflow/promotion-core';
import { customerCode } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomerStatsEntity } from '../customers/entities/customer-stats.entity.js';
import { CustomerRecommendationEntity, RecommendationStatus } from '../customers/entities/customer-recommendation.entity.js';
import { PromotionsService } from './promotions.service.js';
import type { PromotionInputDto } from './promotions.dto.js';
import { MIN_ORDERS_BIRTHDAY, suggestFor, type ProposedPromotion } from './recommendation-rules.js';

/** A suggestion is offered for this many days, then expires unless decided. */
const OPEN_DAYS = 14;
/** After a decision, the same kind of offer is not suggested again for this customer for this many days. */
const QUIET_DAYS = 30;
const DAY = 86_400_000;

export interface RecommendationView {
  id: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  kind: string;
  status: string;
  reason: string;
  offer: string;
  startsOn: string;
  endsOn: string;
  proposal: Record<string, unknown>;
  basis: Record<string, unknown>;
  estimatedCostMinor: number;
  promotionId: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

/**
 * Personal offer suggestions (Stage 9). Made by plain rules from each
 * customer's figures (see recommendation-rules.ts), shown to managers, and
 * only an approval turns one into a promotion for that one customer. That
 * promotion is created, submitted and approved by the approving manager in
 * one step, and audited like any other.
 */
@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly promotions: PromotionsService,
    private readonly audit: AuditService,
  ) {}

  private repo() {
    return this.dataSource.getRepository(CustomerRecommendationEntity);
  }

  async list(ctx: TenantContext, status: string = RecommendationStatus.Pending): Promise<RecommendationView[]> {
    const rows = await this.repo().find({
      where: { tenantId: ctx.tenantId, ...(status === 'ALL' ? {} : { status: status as RecommendationStatus }) },
      order: { createdAt: 'DESC', id: 'ASC' },
      take: 200,
    });
    const customers = rows.length ? await this.dataSource.getRepository(CustomerEntity).find({ where: { tenantId: ctx.tenantId, id: In([...new Set(rows.map((r) => r.customerId))]) }, select: { id: true, name: true, seq: true } }) : [];
    const byId = new Map(customers.map((c) => [c.id, c]));
    return rows.map((r) => this.view(r, byId.get(r.customerId)));
  }

  async summary(ctx: TenantContext) {
    const [pending, approved] = await Promise.all([
      this.repo().count({ where: { tenantId: ctx.tenantId, status: RecommendationStatus.Pending } }),
      this.repo().count({ where: { tenantId: ctx.tenantId, status: RecommendationStatus.Approved } }),
    ]);
    return { pending, approved };
  }

  /** Makes new suggestions for one tenant; expires old and no-longer-true ones. Returns how many are new. */
  async generate(tenantId: string, now = new Date()): Promise<number> {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    const today = localMoment(now, tenant.timeZone).date;
    const stats = await this.dataSource.getRepository(CustomerStatsEntity).find({ where: { tenantId, orders: MoreThan(MIN_ORDERS_BIRTHDAY - 1) } });
    const customers = stats.length ? await this.dataSource.getRepository(CustomerEntity).find({ where: { tenantId, id: In(stats.map((s) => s.customerId)), status: 'ACTIVE' as CustomerEntity['status'] } }) : [];
    const byId = new Map(customers.map((c) => [c.id, c]));
    const productIds = [...new Set(stats.flatMap((s) => s.favouriteProducts.slice(0, 1).map((p) => p.id)))];
    const products = productIds.length ? await this.dataSource.getRepository(ProductEntity).find({ where: { tenantId, id: In(productIds), archivedAt: IsNull() } }) : [];
    const variants = productIds.length ? await this.dataSource.getRepository(ProductVariantEntity).find({ where: { tenantId, productId: In(productIds), archivedAt: IsNull() } }) : [];
    const priceOf = (productId: string): number | null => {
      const p = products.find((x) => x.id === productId);
      if (!p) return null;
      const own = variants.filter((v) => v.productId === productId).map((v) => v.priceMinor);
      // With sizes or portions, the cheapest one: the estimate never overstates the cost.
      return own.length ? Math.min(...own) : p.priceMinor;
    };

    const all = await this.repo().find({ where: { tenantId } });
    const open = all.filter((r) => r.status === RecommendationStatus.Pending);
    const recent = all.filter((r) => r.status !== RecommendationStatus.Pending && r.decidedAt && now.getTime() - r.decidedAt.getTime() < QUIET_DAYS * DAY);
    let created = 0;
    const stillTrue = new Set<string>();

    for (const s of stats) {
      const c = byId.get(s.customerId);
      if (!c) continue;
      const suggestions = suggestFor(
        { customerId: c.id, name: c.name, dateOfBirth: c.dateOfBirth, orders: s.orders, averageOrderMinor: s.averageOrderMinor, lastPurchaseAt: s.lastPurchaseAt, averageDaysBetweenVisits: s.averageDaysBetweenVisits, favouriteProducts: s.favouriteProducts },
        today,
        now,
        priceOf,
      );
      for (const sug of suggestions) {
        const k = `${c.id}:${sug.kind}`;
        stillTrue.add(k);
        if (open.some((r) => r.customerId === c.id && r.kind === sug.kind)) continue;
        if (recent.some((r) => r.customerId === c.id && r.kind === sug.kind)) continue;
        // A rare race with another run is stopped by the unique index (one open per kind and customer).
        const ok = await this.repo()
          .save(this.repo().create({ tenantId, customerId: c.id, kind: sug.kind, status: RecommendationStatus.Pending, reason: sug.reason, proposal: sug.proposal as unknown as Record<string, unknown>, basis: sug.basis, estimatedCostMinor: sug.estimatedCostMinor }))
          .then(() => true)
          .catch(() => false);
        if (ok) created++;
      }
    }

    // Older than two weeks, or no longer true (they came back, the birthday passed): expire.
    for (const r of open) {
      const old = now.getTime() - r.createdAt.getTime() > OPEN_DAYS * DAY;
      if (old || !stillTrue.has(`${r.customerId}:${r.kind}`)) {
        r.status = RecommendationStatus.Expired;
        r.decidedAt = now;
        r.decisionNote = old ? 'Not decided within 14 days' : 'No longer true';
        await this.repo().save(r);
      }
    }
    return created;
  }

  /** Every tenant (after the nightly figures). */
  async generateAll(now = new Date()): Promise<number> {
    const tenants = await this.dataSource.getRepository(TenantEntity).find({ select: { id: true } });
    let n = 0;
    for (const t of tenants) {
      try {
        n += await this.generate(t.id, now);
      } catch (e) {
        this.logger.error(`Offer suggestions for tenant ${t.id} failed: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /**
   * Approves a suggestion: creates the promotion for this customer and
   * switches it on. The manager may lower or raise the percent (1-50%).
   */
  async approve(ctx: TenantContext, id: string, opts: { percentBp?: number; note?: string } = {}): Promise<RecommendationView> {
    const r = await this.pending(ctx, id);
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: r.customerId } });
    if (!customer || customer.status !== 'ACTIVE') throw new ConflictException('This customer is no longer active');
    const proposal = { ...(r.proposal as unknown as ProposedPromotion) };
    if (opts.percentBp !== undefined) {
      if (!Number.isInteger(opts.percentBp) || opts.percentBp < 100 || opts.percentBp > 5000) throw new BadRequestException('The discount must be between 1% and 50%');
      const old = (proposal.reward as { percentBp?: number }).percentBp ?? opts.percentBp;
      proposal.reward = { ...proposal.reward, percentBp: opts.percentBp } as ProposedPromotion['reward'];
      proposal.name = proposal.name.replace(`${old / 100}%`, `${opts.percentBp / 100}%`);
      r.estimatedCostMinor = Math.round((r.estimatedCostMinor * opts.percentBp) / old);
    }
    // A start date already passed (decided late) starts today instead.
    const today = localMoment(new Date(), (await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId })).timeZone).date;
    if (proposal.startsOn < today) proposal.startsOn = today;
    // Branch managers make promotions for their own branch only.
    if (ctx.branchId) proposal.branchIds = [ctx.branchId];
    if (proposal.endsOn < proposal.startsOn) throw new ConflictException('This offer’s dates have passed. Reject it; a new one is suggested if it still fits.');

    const promo = await this.promotions.create(ctx, proposal as unknown as PromotionInputDto);
    try {
      await this.promotions.submit(ctx, promo.id);
      await this.promotions.approve(ctx, promo.id);
    } catch (e) {
      await this.promotions.end(ctx, promo.id).catch(() => undefined);
      throw e;
    }
    r.status = RecommendationStatus.Approved;
    r.promotionId = promo.id;
    r.decidedBy = ctx.staffMemberId;
    r.decidedAt = new Date();
    r.decisionNote = opts.note?.trim() || null;
    r.proposal = proposal as unknown as Record<string, unknown>;
    await this.repo().save(r);
    await this.audit.record(ctx, { action: 'recommendation.approved', entityType: 'customer_recommendation', entityId: r.id, detail: { customerId: r.customerId, kind: r.kind, promotionId: promo.id, percentBp: (proposal.reward as { percentBp?: number }).percentBp } });
    return this.view(r, customer);
  }

  async reject(ctx: TenantContext, id: string, note?: string): Promise<RecommendationView> {
    const r = await this.pending(ctx, id);
    r.status = RecommendationStatus.Rejected;
    r.decidedBy = ctx.staffMemberId;
    r.decidedAt = new Date();
    r.decisionNote = note?.trim() || null;
    await this.repo().save(r);
    await this.audit.record(ctx, { action: 'recommendation.rejected', entityType: 'customer_recommendation', entityId: r.id, detail: { customerId: r.customerId, kind: r.kind, note: r.decisionNote } });
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: r.customerId }, select: { id: true, name: true, seq: true } });
    return this.view(r, customer ?? undefined);
  }

  private async pending(ctx: TenantContext, id: string) {
    const r = await this.repo().findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!r) throw new NotFoundException('Suggestion not found');
    if (r.status !== RecommendationStatus.Pending) throw new ConflictException(`This suggestion is already ${r.status.toLowerCase()}`);
    return r;
  }

  private view(r: CustomerRecommendationEntity, c: Pick<CustomerEntity, 'name' | 'seq'> | undefined): RecommendationView {
    const p = r.proposal as unknown as ProposedPromotion;
    const bp = (p.reward as { percentBp?: number }).percentBp ?? 0;
    const offer = `${bp / 100}% off ${p.reward.kind === 'DISCOUNT' && p.reward.scope === 'ITEMS' ? String(r.basis.productName ?? 'the item') : 'the order'}, ${p.maxPerCustomer === 1 ? 'once' : `up to ${p.maxPerCustomer} times`}`;
    return {
      id: r.id,
      customerId: r.customerId,
      customerName: c?.name ?? '',
      customerCode: c ? customerCode(c.seq) : '',
      kind: r.kind,
      status: r.status,
      reason: r.reason,
      offer,
      startsOn: p.startsOn,
      endsOn: p.endsOn,
      proposal: r.proposal,
      basis: r.basis,
      estimatedCostMinor: r.estimatedCostMinor,
      promotionId: r.promotionId,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
    };
  }
}
