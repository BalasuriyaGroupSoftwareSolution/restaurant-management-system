import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { localMoment, PromotionStatus, type IssuedCoupon } from '@dineflow/promotion-core';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { CouponEntity, CouponStatus } from './entities/coupon.entity.js';
import { PromotionEntity } from './entities/promotion.entity.js';
import { RedemptionStatus } from './entities/promotion-redemption.entity.js';

/** No 0/O or 1/I, so codes read out over the phone are not mistaken. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BATCH = 1000;
/** Codes sent to a till at most (a till keeps them offline). */
const TILL_LIMIT = 20000;

export interface IssueCouponsInput {
  count: number;
  /** Start of each code, e.g. BDAY -> BDAY-7KQ2MX. */
  prefix?: string | null;
  customerId?: string | null;
  maxUses?: number;
  expiresOn?: string | null;
  note?: string | null;
}

export function randomCode(prefix: string | null | undefined, length = 6): string {
  let s = '';
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return prefix ? `${prefix}-${s}` : s;
}

/**
 * Unique coupon codes (Stage 10). A promotion with uniqueCoupons needs one of
 * its issued codes on the order. Each code has its own use limit, expiry and,
 * if set, customer. Uses are the VALID redemptions with the code, so a
 * refund gives the use back, and a till offline can only use a code as often
 * as it knows; the cloud flags a code used more often than allowed.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async issue(ctx: TenantContext, promotionId: string, input: IssueCouponsInput) {
    const promo = await this.dataSource.getRepository(PromotionEntity).findOne({ where: { tenantId: ctx.tenantId, id: promotionId } });
    if (!promo) throw new NotFoundException('Promotion not found');
    if (!promo.uniqueCoupons) throw new BadRequestException('This promotion uses no unique codes. Edit it and choose "Unique codes" first.');
    if (promo.archivedAt || promo.status === PromotionStatus.Ended) throw new ConflictException('This promotion has ended');
    const count = input.count;
    if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH) throw new BadRequestException(`Issue 1 to ${MAX_BATCH} codes at a time`);
    const maxUses = input.maxUses ?? 1;
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000) throw new BadRequestException('Uses per code: 1 to 1000');
    const prefix = input.prefix?.trim().toUpperCase() || null;
    if (prefix && !/^[A-Z0-9]{2,12}$/.test(prefix)) throw new BadRequestException('Start of code: 2 to 12 capital letters or digits');
    if (input.expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn)) throw new BadRequestException('Expiry must be a date');
    if (input.expiresOn && promo.endsOn && input.expiresOn > promo.endsOn) throw new BadRequestException(`The promotion ends on ${promo.endsOn}; codes cannot last longer`);
    if (input.customerId) {
      const c = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: input.customerId } });
      if (!c || c.status !== 'ACTIVE') throw new BadRequestException('Customer not found');
    }
    if (input.customerId && count > 1) throw new BadRequestException('A customer gets one code; give it more uses instead');

    return this.dataSource.transaction(async (m) => {
      const codes: string[] = [];
      const shared = new Set(((await m.query(`SELECT "couponCode" FROM promotion WHERE "tenantId" = $1 AND "couponCode" IS NOT NULL`, [ctx.tenantId])) as { couponCode: string }[]).map((r) => r.couponCode));
      let tries = 0;
      while (codes.length < count) {
        if (++tries > count * 20) throw new ConflictException('Could not make enough different codes. Use a longer start or fewer codes.');
        const code = randomCode(prefix);
        if (shared.has(code) || codes.includes(code)) continue;
        const inserted = (await m.query(
          `INSERT INTO coupon (id, "tenantId", "promotionId", code, "customerId", "maxUses", "expiresOn", note, "createdBy") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT ("tenantId", code) DO NOTHING RETURNING id`,
          [generateShortId(), ctx.tenantId, promo.id, code, input.customerId ?? null, maxUses, input.expiresOn ?? null, input.note?.trim() || null, ctx.staffMemberId],
        )) as { id: string }[];
        if (inserted.length) codes.push(code);
      }
      await this.audit.record(ctx, { action: 'coupon.issued', entityType: 'promotion', entityId: promo.id, detail: { count, prefix, customerId: input.customerId ?? null, maxUses, expiresOn: input.expiresOn ?? null } }, m);
      return { codes };
    });
  }

  async list(ctx: TenantContext, promotionId: string) {
    const rows = await this.dataSource.getRepository(CouponEntity).find({ where: { tenantId: ctx.tenantId, promotionId }, order: { createdAt: 'DESC', code: 'ASC' }, take: 5000 });
    const uses = await this.uses(ctx.tenantId, rows.map((r) => r.code));
    const customers = await this.customerNames(ctx.tenantId, rows.map((r) => r.customerId));
    const today = await this.today(ctx.tenantId);
    return rows.map((r) => {
      const u = uses.get(r.code) ?? { uses: 0, discountMinor: 0, flagged: 0 };
      const state = r.status === CouponStatus.Void ? 'VOID' : r.expiresOn && r.expiresOn < today ? 'EXPIRED' : u.uses >= r.maxUses ? 'USED' : 'ACTIVE';
      return { id: r.id, code: r.code, customerId: r.customerId, customerName: r.customerId ? (customers.get(r.customerId) ?? null) : null, maxUses: r.maxUses, expiresOn: r.expiresOn, status: r.status, state, uses: u.uses, discountMinor: u.discountMinor, flagged: u.flagged, note: r.note, createdAt: r.createdAt.toISOString() };
    });
  }

  async void(ctx: TenantContext, id: string) {
    const repo = this.dataSource.getRepository(CouponEntity);
    const row = await repo.findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!row) throw new NotFoundException('Coupon not found');
    if (row.status === CouponStatus.Void) return { ok: true };
    row.status = CouponStatus.Void;
    row.voidedAt = new Date();
    await repo.save(row);
    // Promotions are resent to tills on their next pull; a voided code stops working there too.
    await this.dataSource.query(`UPDATE promotion SET "updatedAt" = now() WHERE id = $1`, [row.promotionId]);
    await this.audit.record(ctx, { action: 'coupon.voided', entityType: 'coupon', entityId: row.id, detail: { code: row.code, promotionId: row.promotionId } });
    return { ok: true };
  }

  /** Coupon usage report: one row per promotion with codes (shared or unique). */
  async report(ctx: TenantContext) {
    const rows = (await this.dataSource.query(
      `SELECT p.id, p.name, p.status, p."couponCode", p."uniqueCoupons", p."endsOn",
              (SELECT count(*)::int FROM coupon c WHERE c."promotionId" = p.id) AS issued,
              (SELECT count(*)::int FROM coupon c WHERE c."promotionId" = p.id AND c.status = 'VOID') AS voided,
              (SELECT count(DISTINCT r."couponCode")::int FROM promotion_redemption r WHERE r."promotionId" = p.id AND r.status = 'VALID' AND r."couponCode" IS NOT NULL) AS "codesUsed",
              (SELECT count(*)::int FROM promotion_redemption r WHERE r."promotionId" = p.id AND r.status = 'VALID') AS uses,
              (SELECT coalesce(sum(r."discountMinor"), 0)::bigint FROM promotion_redemption r WHERE r."promotionId" = p.id AND r.status = 'VALID') AS "discountMinor",
              (SELECT count(*)::int FROM promotion_redemption r WHERE r."promotionId" = p.id AND r.status = 'FLAGGED') AS flagged
         FROM promotion p
        WHERE p."tenantId" = $1 AND (p."couponCode" IS NOT NULL OR p."uniqueCoupons") AND p."archivedAt" IS NULL
        ORDER BY p."createdAt" DESC`,
      [ctx.tenantId],
    )) as Record<string, unknown>[];
    return rows.map((r) => ({ ...r, discountMinor: Number(r.discountMinor) }));
  }

  /* ------------------------------- tills and checks ------------------------------ */

  /** Usable codes of these promotions, with their uses, for a till to keep offline. */
  async forTill(tenantId: string, promotionIds: string[]): Promise<Record<string, IssuedCoupon>> {
    if (promotionIds.length === 0) return {};
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const rows = await this.dataSource
      .getRepository(CouponEntity)
      .createQueryBuilder('c')
      .where('c."tenantId" = :t AND c."promotionId" IN (:...ids) AND c.status = :s', { t: tenantId, ids: promotionIds, s: CouponStatus.Active })
      // A day of slack for time zones; the engine checks the exact date.
      .andWhere('(c."expiresOn" IS NULL OR c."expiresOn" >= :y)', { y: yesterday })
      .orderBy('c."createdAt"', 'DESC')
      .take(TILL_LIMIT)
      .getMany();
    const uses = await this.uses(tenantId, rows.map((r) => r.code));
    return Object.fromEntries(rows.map((r) => [r.code, { promotionId: r.promotionId, customerId: r.customerId, expiresOn: r.expiresOn, maxUses: r.maxUses, uses: uses.get(r.code)?.uses ?? 0 }]));
  }

  /**
   * The codes on an order as the cloud check needs them. Uses are left at 0:
   * a code used too often is flagged on the redemption, like other limits,
   * not treated as a wrong calculation. A void or unknown code is left out,
   * so the check shows the difference.
   */
  async forCheck(m: EntityManager, tenantId: string, codes: string[]): Promise<Record<string, IssuedCoupon>> {
    const clean = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
    if (clean.length === 0) return {};
    const rows = await m.find(CouponEntity, { where: { tenantId, code: In(clean), status: CouponStatus.Active } });
    return Object.fromEntries(rows.map((r) => [r.code, { promotionId: r.promotionId, customerId: r.customerId, expiresOn: r.expiresOn, maxUses: r.maxUses, uses: 0 }]));
  }

  /** Uses of a code on other orders, and its limit; null when it is not an issued code. */
  async overUsed(m: EntityManager, tenantId: string, code: string, salesOrderId: string): Promise<{ maxUses: number; uses: number } | null> {
    const c = await m.findOne(CouponEntity, { where: { tenantId, code } });
    if (!c) return null;
    const [r] = (await m.query(`SELECT count(*)::int AS n FROM promotion_redemption WHERE "tenantId" = $1 AND "couponCode" = $2 AND status = $3 AND "salesOrderId" <> $4`, [tenantId, code, RedemptionStatus.Valid, salesOrderId])) as { n: number }[];
    return { maxUses: c.maxUses, uses: r?.n ?? 0 };
  }

  private async uses(tenantId: string, codes: string[]): Promise<Map<string, { uses: number; discountMinor: number; flagged: number }>> {
    if (codes.length === 0) return new Map();
    const rows = (await this.dataSource.query(
      `SELECT "couponCode" AS code, count(*) FILTER (WHERE status = 'VALID')::int AS uses, coalesce(sum("discountMinor") FILTER (WHERE status = 'VALID'), 0)::bigint AS d, count(*) FILTER (WHERE status = 'FLAGGED')::int AS flagged
         FROM promotion_redemption WHERE "tenantId" = $1 AND "couponCode" = ANY($2) GROUP BY 1`,
      [tenantId, codes],
    )) as { code: string; uses: number; d: string; flagged: number }[];
    return new Map(rows.map((r) => [r.code, { uses: r.uses, discountMinor: Number(r.d), flagged: r.flagged }]));
  }

  private async customerNames(tenantId: string, ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map<string, string>();
    const rows = await this.dataSource.getRepository(CustomerEntity).find({ where: { tenantId, id: In(unique) }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async today(tenantId: string) {
    const t = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    return localMoment(new Date(), t.timeZone).date;
  }

  /** Promotions with unique codes that a till may use now. */
  async activeUniqueIds(tenantId: string): Promise<string[]> {
    return (await this.dataSource.getRepository(PromotionEntity).find({ where: { tenantId, uniqueCoupons: true, status: PromotionStatus.Active, archivedAt: IsNull() }, select: { id: true } })).map((p) => p.id);
  }
}
