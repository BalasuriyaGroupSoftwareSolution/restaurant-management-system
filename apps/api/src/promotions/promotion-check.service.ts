import { Injectable } from '@nestjs/common';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { evaluatePromotions, PromoCheck, PromotionStatus, promotionLinesOf, rewardPriceKey, type PromotionDefinition, type PromotionFeed } from '@dineflow/promotion-core';
import type { PosOrder } from '@dineflow/shared-types';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import type { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { PromotionEntity } from './entities/promotion.entity.js';
import { PromotionRedemptionEntity, RedemptionStatus } from './entities/promotion-redemption.entity.js';
import { PromotionRevisionEntity } from './entities/promotion-revision.entity.js';
import { toDefinition } from './promotions.service.js';
import { CouponsService } from './coupons.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';

/** Statuses whose promotions count as given. A refund or void gives them back. */
const COUNTED = new Set(['PAID']);
const GIVEN_BACK = new Set(['REFUNDED', 'VOIDED']);

/**
 * The tills apply promotions offline; the cloud checks them, as it checks tax.
 *
 * - GET /sync/promotions: the approved promotions a till may use, with usage.
 * - When a paid order arrives, the cloud runs the same engine on the same
 *   moment with the approved version the till used. A different result marks
 *   the order MISMATCH; the sale always stands.
 * - Each promotion on a paid order becomes one redemption row. It is FLAGGED
 *   (not counted) when the check fails or an offline till went past a limit,
 *   and REVERSED when the order is refunded.
 */
@Injectable()
export class PromotionCheckService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly intelligence: CustomerIntelligenceService,
    private readonly coupons: CouponsService,
    private readonly loyalty: LoyaltyService,
  ) {}

  async feed(terminal: TerminalEntity): Promise<PromotionFeed> {
    const rows = await this.dataSource.getRepository(PromotionEntity).find({ where: { tenantId: terminal.tenantId, status: PromotionStatus.Active, archivedAt: IsNull() }, order: { priority: 'DESC', id: 'ASC' } });
    const promotions = rows.filter((p) => !p.branchIds?.length || p.branchIds.includes(terminal.branchId)).map(toDefinition);
    const usage: PromotionFeed['usage'] = {};
    if (promotions.length) {
      const counts: { promotionId: string; n: string; d: string }[] = await this.dataSource.query(
        `SELECT "promotionId", count(*) AS n, coalesce(sum("discountMinor"), 0) AS d FROM promotion_redemption
          WHERE "tenantId" = $1 AND "promotionId" = ANY($2) AND status = $3 GROUP BY 1`,
        [terminal.tenantId, promotions.map((p) => p.id), RedemptionStatus.Valid],
      );
      for (const c of counts) usage[c.promotionId] = { total: Number(c.n), discountMinor: Number(c.d) };
    }
    // Unique coupon codes of these promotions, and the loyalty rules, so the till works offline.
    const coupons = await this.coupons.forTill(terminal.tenantId, promotions.filter((p) => p.uniqueCoupons).map((p) => p.id));
    return { promotions, usage, coupons, loyalty: await this.loyalty.rulesForTill(terminal.tenantId), serverTime: new Date().toISOString() };
  }

  /** Runs inside the push transaction, after the order row is saved. Sets promoCheck on the row and writes redemptions. */
  async afterOrder(m: EntityManager, row: SalesOrderEntity, order: PosOrder): Promise<void> {
    const promos = order.promotions ?? null;
    const redemptions = m.getRepository(PromotionRedemptionEntity);
    if (GIVEN_BACK.has(order.status)) {
      await redemptions.update({ salesOrderId: row.id }, { status: RedemptionStatus.Reversed, note: order.status === 'REFUNDED' ? 'Order refunded' : 'Order voided' });
      return;
    }
    if (!COUNTED.has(order.status)) return;
    if (!promos || promos.applied.length === 0) {
      await m.update('sales_order', { id: row.id }, { promoCheck: PromoCheck.None, promoCheckDetail: null });
      await redemptions.delete({ salesOrderId: row.id });
      return;
    }

    // The approved versions the till used. A promotion the cloud does not know cannot be checked.
    const ids = [...new Set(promos.applied.map((a) => a.promotionId))];
    const known = await m.getRepository(PromotionEntity).find({ where: { tenantId: row.tenantId, id: In(ids) } });
    const revisions = await m.getRepository(PromotionRevisionEntity).find({ where: { tenantId: row.tenantId, promotionId: In(ids) } });
    const defs: PromotionDefinition[] = [];
    const missing: string[] = [];
    for (const a of promos.applied) {
      const rev = revisions.find((r) => r.promotionId === a.promotionId && r.version === a.version);
      if (rev) defs.push(rev.definition as PromotionDefinition);
      else missing.push(a.name);
    }

    let check: PromoCheck = PromoCheck.NotChecked;
    let detail: Record<string, unknown> = { tillDiscountMinor: promos.totalDiscountMinor };
    if (missing.length === 0) {
      const products = await m.getRepository(ProductEntity).find({ where: { tenantId: row.tenantId, id: In([...new Set(order.lines.map((l) => l.productId))]) }, select: { id: true, categoryId: true } });
      const category = new Map(products.map((p) => [p.id, p.categoryId]));
      const lines = promotionLinesOf(order.lines, (id) => category.get(id));
      const rewardPrices: Record<string, number> = {};
      for (const l of order.lines) rewardPrices[rewardPriceKey(l.productId, l.variantId)] ??= l.unitPriceMinor - (l.modifiers ?? []).reduce((s, x) => s + x.priceMinor, 0);
      const previousOrders = row.customerId
        ? Number(
            ((await m.query(`SELECT count(*) AS n FROM sales_order WHERE "tenantId" = $1 AND "customerId" = $2 AND status = 'PAID' AND id <> $3 AND "paidAt" < $4`, [row.tenantId, row.customerId, row.id, row.paidAt ?? new Date()])) as { n: string }[])[0]
              ?.n ?? 0,
          )
        : 0;
      // Limits are left out here: an offline till may pass one, which is flagged below, not treated as a wrong calculation.
      const result = evaluatePromotions(defs, lines, {
        date: promos.date,
        time: promos.time,
        weekday: promos.weekday,
        branchId: row.branchId,
        // The customer's groups as the cloud knows them now (before this order counts). A till with older groups shows up as "differs" for review.
        customer: row.customerId ? { id: row.customerId, segments: await this.intelligence.segmentsOf(row.tenantId, row.customerId, m), previousOrders, loyaltyMember: await this.loyalty.isMember(row.tenantId, row.customerId, m) } : null,
        couponCodes: promos.couponCodes,
        coupons: await this.coupons.forCheck(m, row.tenantId, promos.couponCodes ?? []),
      }, rewardPrices);
      const cloud = new Map(result.applied.map((a) => [a.promotionId, a.discountMinor]));
      const differs = promos.applied.filter((a) => cloud.get(a.promotionId) !== a.discountMinor).map((a) => ({ promotion: a.name, till: a.discountMinor, cloud: cloud.get(a.promotionId) ?? 0 }));
      check = differs.length === 0 && result.totalDiscountMinor === promos.totalDiscountMinor ? PromoCheck.Ok : PromoCheck.Mismatch;
      detail = { tillDiscountMinor: promos.totalDiscountMinor, cloudDiscountMinor: result.totalDiscountMinor, differences: differs };
    } else {
      detail.unknownVersions = missing;
    }
    await m.update('sales_order', { id: row.id }, { promoCheck: check, promoCheckDetail: detail });

    // One redemption per promotion on this order; limits counted with the other orders' VALID ones.
    for (const a of promos.applied) {
      const p = known.find((k) => k.id === a.promotionId);
      if (!p) continue; // the cloud has no such promotion: nothing to count against
      const notes: string[] = [];
      if (check === PromoCheck.Mismatch) notes.push('The cloud worked out a different discount');
      if (check === PromoCheck.NotChecked) notes.push('Version not known to the cloud');
      const [used] = (await m.query(
        `SELECT count(*) AS n, count(*) FILTER (WHERE "customerId" = $3) AS mine, coalesce(sum("discountMinor"), 0) AS d FROM promotion_redemption
          WHERE "tenantId" = $1 AND "promotionId" = $2 AND status = 'VALID' AND "salesOrderId" <> $4`,
        [row.tenantId, p.id, row.customerId, row.id],
      )) as { n: string; mine: string; d: string }[];
      if (p.maxRedemptions !== null && Number(used!.n) >= p.maxRedemptions) notes.push('Used more times than allowed (till was offline)');
      if (p.maxPerCustomer !== null && row.customerId && Number(used!.mine) >= p.maxPerCustomer) notes.push('Used more times by this customer than allowed');
      if (p.budgetMinor !== null && Number(used!.d) + a.discountMinor > p.budgetMinor) notes.push('Went over the budget (till was offline)');
      if (p.uniqueCoupons && a.couponCode) {
        const code = await this.coupons.overUsed(m, row.tenantId, a.couponCode, row.id);
        if (code && code.uses >= code.maxUses) notes.push(`Coupon ${a.couponCode} used more times than allowed`);
      }
      const values = {
        tenantId: row.tenantId,
        promotionId: p.id,
        promotionVersion: a.version,
        salesOrderId: row.id,
        branchId: row.branchId,
        customerId: row.customerId,
        businessDate: row.businessDate,
        discountMinor: a.discountMinor,
        freeUnits: a.freeUnits,
        couponCode: a.couponCode,
        status: notes.length ? RedemptionStatus.Flagged : RedemptionStatus.Valid,
        note: notes.join('. ').slice(0, 300) || null,
      };
      const existing = await redemptions.findOne({ where: { salesOrderId: row.id, promotionId: p.id } });
      await redemptions.save(existing ? Object.assign(existing, values) : redemptions.create(values));
    }
    // Promotions no longer on the order (the till changed it before payment).
    const stale = (await redemptions.find({ where: { salesOrderId: row.id } })).filter((r) => !ids.includes(r.promotionId));
    if (stale.length) await redemptions.remove(stale);
  }
}

