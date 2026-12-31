import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { localMoment } from '@dineflow/promotion-core';
import { FeatureKey } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { CorporateAgreementEntity } from '../vouchers/entities/voucher.entities.js';
import { CorporateService } from '../corporate/corporate.service.js';
import { isLocalDate } from '../reservations/zoned-time.js';

const n = (v: unknown) => Number(v ?? 0);

/**
 * Voucher reports. The figures are kept apart on purpose, because they are
 * booked differently:
 *  - gift (stored-value) vouchers: value issued, used, given back, lost and
 *    cancelled, and the value still owed (a liability, not sales);
 *  - discount vouchers: discounts given (a reduction of sales, not a payment);
 *  - corporate: prepaid money held for companies (a liability) and statements
 *    owed (a receivable).
 * How each is taxed and booked is the restaurant's accountant's decision.
 */
@Injectable()
export class VoucherReportsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly entitlements: EntitlementsService,
    private readonly corporate: CorporateService,
  ) {}

  async report(ctx: TenantContext, q: { from?: string; to?: string; branchId?: string }) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const tz = tenant.timeZone;
    const today = localMoment(new Date(), tz).date;
    const to = q.to ?? today;
    const from = q.from ?? `${to.slice(0, 7)}-01`;
    if (!isLocalDate(from) || !isLocalDate(to) || to < from) throw new BadRequestException('Choose a period (from and to dates)');
    // Branch-limited staff only ever see their own branch.
    const branchId = ctx.branchId ?? q.branchId ?? null;
    const advanced = await this.entitlements.has(ctx.tenantId, FeatureKey.VOUCHER_ADVANCED_ANALYTICS);
    const corporateOn = await this.entitlements.has(ctx.tenantId, FeatureKey.VOUCHER_CORPORATE);

    // Period bounds as instants in the restaurant's time zone.
    const start = `($3::date::timestamp AT TIME ZONE $2)`;
    const end = `(($4::date + 1)::timestamp AT TIME ZONE $2)`;
    const p = [ctx.tenantId, tz, from, to] as unknown[];
    // A branch filter on campaigns: a campaign "belongs" to a branch user when it is limited to that branch.
    const campBranch = branchId ? `AND c."branchIds" = ARRAY[$5]::varchar[]` : '';
    const ledBranch = branchId ? `AND (l."branchId" = $5 OR (l."branchId" IS NULL AND c."branchIds" = ARRAY[$5]::varchar[]))` : '';
    if (branchId) p.push(branchId);

    const [gift] = (await this.dataSource.query(
      `SELECT
          coalesce(sum(l."amountMinor") FILTER (WHERE l.type = 'ISSUE'), 0)::bigint AS issued,
          count(*) FILTER (WHERE l.type = 'ISSUE')::int AS "issuedCount",
          coalesce(-sum(l."amountMinor") FILTER (WHERE l.type = 'REDEEM'), 0)::bigint AS redeemed,
          coalesce(sum(l."amountMinor") FILTER (WHERE l.type = 'REVERSE'), 0)::bigint AS reversed,
          coalesce(sum(l."amountMinor") FILTER (WHERE l.type = 'ADJUST'), 0)::bigint AS adjusted,
          coalesce(-sum(l."amountMinor") FILTER (WHERE l.type = 'CANCEL'), 0)::bigint AS cancelled,
          coalesce(-sum(l."amountMinor") FILTER (WHERE l.type = 'FORFEIT'), 0)::bigint AS forfeited,
          coalesce(-sum(l."amountMinor") FILTER (WHERE l.type = 'CONVERT'), 0)::bigint AS converted
         FROM voucher_ledger l JOIN voucher v ON v.id = l."voucherId" JOIN voucher_campaign c ON c.id = v."campaignId"
        WHERE l."tenantId" = $1 AND c.kind = 'STORED_VALUE' AND l."occurredAt" >= ${start} AND l."occurredAt" < ${end} ${ledBranch}`,
      p,
    )) as Record<string, string>[];

    // Value owed on gift vouchers at the start and end of the period: the ledger summed up to that moment.
    const [owed] = (await this.dataSource.query(
      `SELECT
          coalesce(sum(l."amountMinor") FILTER (WHERE l."occurredAt" < ($3::date::timestamp AT TIME ZONE $2)), 0)::bigint AS opening,
          coalesce(sum(l."amountMinor") FILTER (WHERE l."occurredAt" < (($4::date + 1)::timestamp AT TIME ZONE $2)), 0)::bigint AS closing
         FROM voucher_ledger l JOIN voucher v ON v.id = l."voucherId" JOIN voucher_campaign c ON c.id = v."campaignId"
        WHERE l."tenantId" = $1 AND c.kind = 'STORED_VALUE' ${campBranch}`,
      p,
    )) as Record<string, string>[];

    // Today: what can still be spent, and what expired but is still held until the restaurant decides.
    const pNow = [ctx.tenantId, today, ...(branchId ? [branchId] : [])];
    const campBranchNow = branchId ? `AND c."branchIds" = ARRAY[$3]::varchar[]` : '';
    const [now] = (await this.dataSource.query(
      `SELECT
          coalesce(sum(v."balanceMinor") FILTER (WHERE v.status = 'ACTIVE' AND coalesce(v."expiresOn", c."expiresOn", '9999-12-31') >= $2), 0)::bigint AS outstanding,
          count(*) FILTER (WHERE v.status = 'ACTIVE' AND v."balanceMinor" > 0 AND coalesce(v."expiresOn", c."expiresOn", '9999-12-31') >= $2)::int AS "outstandingCount",
          coalesce(sum(v."balanceMinor") FILTER (WHERE v.status = 'EXPIRED' OR (v.status = 'ACTIVE' AND coalesce(v."expiresOn", c."expiresOn") < $2)), 0)::bigint AS "expiredHeld"
         FROM voucher v JOIN voucher_campaign c ON c.id = v."campaignId"
        WHERE v."tenantId" = $1 AND c.kind = 'STORED_VALUE' ${campBranchNow}`,
      pNow,
    )) as Record<string, string>[];

    const redBranch = branchId ? `AND r."branchId" = $5` : '';
    const [uses] = (await this.dataSource.query(
      `SELECT count(*) FILTER (WHERE r.status <> 'REVERSED')::int AS uses,
              count(*) FILTER (WHERE r.status <> 'REVERSED' AND r.mode = 'OFFLINE')::int AS offline,
              count(*) FILTER (WHERE r.status = 'FLAGGED' AND r.resolution IS NULL)::int AS flagged,
              coalesce(sum(r."overdrawnMinor") FILTER (WHERE r.status = 'FLAGGED' AND r.resolution IS NULL), 0)::bigint AS uncovered,
              coalesce(sum(r."overdrawnMinor") FILTER (WHERE r.resolution = 'ABSORBED'), 0)::bigint AS absorbed
         FROM voucher_redemption r
        WHERE r."tenantId" = $1 AND r."redeemedAt" >= ($3::date::timestamp AT TIME ZONE $2) AND r."redeemedAt" < (($4::date + 1)::timestamp AT TIME ZONE $2) ${redBranch}`,
      p,
    )) as Record<string, string>[];

    // Gift vouchers sold on tills: money taken, owed to the customer, not sales.
    const saleBranch = branchId ? `AND s."branchId" = $5` : '';
    const [tillSales] = (await this.dataSource.query(
      `SELECT count(*) FILTER (WHERE s.status = 'VALID')::int AS sold,
              coalesce(sum(s."amountMinor") FILTER (WHERE s.status = 'VALID' AND s.method = 'CASH'), 0)::bigint AS cash,
              coalesce(sum(s."amountMinor") FILTER (WHERE s.status = 'VALID' AND s.method = 'CARD'), 0)::bigint AS card,
              count(*) FILTER (WHERE s.status = 'VOIDED')::int AS voided
         FROM voucher_sale s
        WHERE s."tenantId" = $1 AND s."soldAt" >= ($3::date::timestamp AT TIME ZONE $2) AND s."soldAt" < (($4::date + 1)::timestamp AT TIME ZONE $2) ${saleBranch}`,
      p,
    )) as Record<string, string>[];

    const discBranch = branchId ? `AND r."branchId" = $5` : '';
    const [discount] = (await this.dataSource.query(
      `SELECT count(*)::int AS uses, coalesce(sum(r."discountMinor"), 0)::bigint AS discount
         FROM promotion_redemption r
         JOIN voucher v ON v."tenantId" = r."tenantId" AND v.code = r."couponCode"
         JOIN voucher_campaign c ON c.id = v."campaignId" AND c.kind = 'DISCOUNT'
        WHERE r."tenantId" = $1 AND r.status = 'VALID' AND r."businessDate" BETWEEN $3 AND $4 ${discBranch} AND $2::text IS NOT NULL`,
      p,
    )) as Record<string, string>[];

    const campaigns = (await this.dataSource.query(
      `SELECT c.id, c.name, c.kind, c.status, c.purpose,
              (SELECT count(*) FROM voucher v WHERE v."campaignId" = c.id AND v."createdAt" >= ($3::date::timestamp AT TIME ZONE $2) AND v."createdAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::int AS issued,
              (SELECT coalesce(sum(v."initialMinor"), 0) FROM voucher v WHERE v."campaignId" = c.id AND v."createdAt" >= ($3::date::timestamp AT TIME ZONE $2) AND v."createdAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::bigint AS "issuedValue",
              (SELECT coalesce(-sum(l."amountMinor"), 0) FROM voucher_ledger l JOIN voucher v ON v.id = l."voucherId" WHERE v."campaignId" = c.id AND l.type IN ('REDEEM', 'REVERSE', 'CONVERT') AND l."occurredAt" >= ($3::date::timestamp AT TIME ZONE $2) AND l."occurredAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::bigint AS redeemed,
              (SELECT count(*) FROM voucher_redemption r WHERE r."campaignId" = c.id AND r.status <> 'REVERSED' AND r."redeemedAt" >= ($3::date::timestamp AT TIME ZONE $2) AND r."redeemedAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::int AS "giftUses",
              (SELECT coalesce(sum(v."balanceMinor"), 0) FROM voucher v WHERE v."campaignId" = c.id AND v.status = 'ACTIVE')::bigint AS outstanding,
              (SELECT count(*) FROM promotion_redemption pr JOIN voucher v ON v."tenantId" = pr."tenantId" AND v.code = pr."couponCode" WHERE v."campaignId" = c.id AND pr.status = 'VALID' AND pr."businessDate" BETWEEN $3 AND $4)::int AS "discountUses",
              (SELECT coalesce(sum(pr."discountMinor"), 0) FROM promotion_redemption pr JOIN voucher v ON v."tenantId" = pr."tenantId" AND v.code = pr."couponCode" WHERE v."campaignId" = c.id AND pr.status = 'VALID' AND pr."businessDate" BETWEEN $3 AND $4)::bigint AS discount
         FROM voucher_campaign c
        WHERE c."tenantId" = $1 AND c."archivedAt" IS NULL ${campBranch}
        ORDER BY c."createdAt" DESC
        LIMIT 200`,
      p,
    )) as Record<string, unknown>[];

    let byBranch: { branchId: string; name: string; uses: number; redeemedMinor: number; discountMinor: number }[] | null = null;
    let byDay: { date: string; redeemedMinor: number; uses: number }[] | null = null;
    if (advanced) {
      const rows = (await this.dataSource.query(
        `SELECT b.id AS "branchId", b.name,
                (SELECT count(*) FROM voucher_redemption r WHERE r."branchId" = b.id AND r.status <> 'REVERSED' AND r."redeemedAt" >= ($3::date::timestamp AT TIME ZONE $2) AND r."redeemedAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::int AS uses,
                (SELECT coalesce(-sum(l."amountMinor"), 0) FROM voucher_ledger l WHERE l."tenantId" = $1 AND l."branchId" = b.id AND l.type IN ('REDEEM', 'REVERSE') AND l."occurredAt" >= ($3::date::timestamp AT TIME ZONE $2) AND l."occurredAt" < (($4::date + 1)::timestamp AT TIME ZONE $2))::bigint AS redeemed,
                (SELECT coalesce(sum(pr."discountMinor"), 0) FROM promotion_redemption pr JOIN voucher v ON v."tenantId" = pr."tenantId" AND v.code = pr."couponCode" JOIN voucher_campaign c ON c.id = v."campaignId" AND c.kind = 'DISCOUNT' WHERE pr."branchId" = b.id AND pr.status = 'VALID' AND pr."businessDate" BETWEEN $3 AND $4)::bigint AS discount
           FROM branch b WHERE b."tenantId" = $1 ${branchId ? 'AND b.id = $5' : ''} ORDER BY b.name`,
        p,
      )) as Record<string, unknown>[];
      byBranch = rows.map((r) => ({ branchId: String(r.branchId), name: String(r.name), uses: n(r.uses), redeemedMinor: n(r.redeemed), discountMinor: n(r.discount) }));
      const days = (await this.dataSource.query(
        `SELECT ((r."redeemedAt" AT TIME ZONE $2)::date)::text AS date, count(*)::int AS uses, coalesce(sum(r."coveredMinor"), 0)::bigint AS redeemed
           FROM voucher_redemption r
          WHERE r."tenantId" = $1 AND r.status <> 'REVERSED' AND r."redeemedAt" >= ($3::date::timestamp AT TIME ZONE $2) AND r."redeemedAt" < (($4::date + 1)::timestamp AT TIME ZONE $2) ${redBranch}
          GROUP BY 1 ORDER BY 1`,
        p,
      )) as Record<string, unknown>[];
      byDay = days.map((d) => ({ date: String(d.date), uses: n(d.uses), redeemedMinor: n(d.redeemed) }));
    }

    let corporate: Record<string, number> | null = null;
    if (corporateOn && !branchId) {
      const agreements = await this.dataSource.getRepository(CorporateAgreementEntity).find({ where: { tenantId: ctx.tenantId }, select: { id: true, model: true } });
      const sum = { prepaidHeldMinor: 0, prepaidUnappliedMinor: 0, owedMinor: 0, overdueMinor: 0, unbilledMinor: 0, outstandingVoucherValueMinor: 0 };
      for (const a of agreements.slice(0, 500)) {
        const s = await this.corporate.summary(ctx, a.id);
        if (a.model === 'PREPAID') {
          sum.prepaidHeldMinor += s.prepaidHeldMinor;
          sum.prepaidUnappliedMinor += s.prepaidUnappliedMinor;
        }
        sum.owedMinor += s.owedMinor;
        sum.overdueMinor += s.overdueMinor;
        sum.unbilledMinor += s.unbilledMinor;
        sum.outstandingVoucherValueMinor += s.outstandingVoucherValueMinor;
      }
      const [received] = (await this.dataSource.query(
        `SELECT coalesce(sum(t."amountMinor") FILTER (WHERE t.type = 'DEPOSIT'), 0)::bigint AS deposits,
                coalesce(sum(t."amountMinor") FILTER (WHERE t.type = 'PAYMENT'), 0)::bigint AS payments
           FROM corporate_transaction t WHERE t."tenantId" = $1 AND t."occurredOn" BETWEEN $3 AND $4 AND $2::text IS NOT NULL`,
        [ctx.tenantId, tz, from, to],
      )) as Record<string, string>[];
      corporate = { ...sum, prepaidReceivedMinor: n(received!.deposits), statementPaymentsMinor: n(received!.payments), agreements: agreements.length };
    }

    const g = gift!;
    return {
      period: { from, to, today, timeZone: tz, branchId },
      gift: {
        openingOwedMinor: n(owed!.opening),
        issuedCount: n(g.issuedCount),
        issuedMinor: n(g.issued),
        redeemedMinor: n(g.redeemed),
        reversedMinor: n(g.reversed),
        netRedeemedMinor: n(g.redeemed) - n(g.reversed),
        adjustedMinor: n(g.adjusted),
        cancelledMinor: n(g.cancelled),
        /** Value lost on single-visit vouchers. Whether it is income is the accountant's decision. */
        forfeitedMinor: n(g.forfeited),
        /** Value the customer turned into loyalty points (used, no longer owed as voucher value). */
        convertedMinor: n(g.converted),
        closingOwedMinor: n(owed!.closing),
        /** Today: still spendable. */
        outstandingMinor: n(now!.outstanding),
        outstandingCount: n(now!.outstandingCount),
        /** Today: expired with value left, still held until the restaurant decides. */
        expiredHeldMinor: n(now!.expiredHeld),
      },
      /** Gift vouchers sold on tills in the period (their value is in gift.issuedMinor too). */
      tillSales: { count: n(tillSales!.sold), cashMinor: n(tillSales!.cash), cardMinor: n(tillSales!.card), voided: n(tillSales!.voided) },
      discount: { uses: n(discount!.uses), discountMinor: n(discount!.discount) },
      uses: { count: n(uses!.uses), offline: n(uses!.offline), flagged: n(uses!.flagged), uncoveredMinor: n(uses!.uncovered), absorbedMinor: n(uses!.absorbed) },
      campaigns: campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        status: c.status,
        purpose: c.purpose,
        issued: n(c.issued),
        issuedValueMinor: n(c.issuedValue),
        redeemedMinor: n(c.redeemed),
        uses: n(c.giftUses) + n(c.discountUses),
        outstandingMinor: n(c.outstanding),
        discountMinor: n(c.discount),
      })),
      corporate,
      byBranch,
      byDay,
      advanced,
    };
  }
}
