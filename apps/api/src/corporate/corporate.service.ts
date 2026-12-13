import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { localMoment } from '@dineflow/promotion-core';
import { formatCode } from '@dineflow/voucher-core';
import { FeatureKey, FeatureLimit } from '@dineflow/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import {
  CorporateAccountEntity,
  CorporateAgreementEntity,
  CorporateAllocationEntity,
  CorporateEmployeeEntity,
  CorporateSettlementEntity,
  CorporateSettlementLineEntity,
  CorporateTransactionEntity,
  VoucherCampaignEntity,
  VoucherEntity,
  VoucherLedgerEntity,
  VoucherRedemptionEntity,
} from '../vouchers/entities/voucher.entities.js';
import { csvCell, minorToText } from '../vouchers/voucher-rules.js';
import { VouchersService } from '../vouchers/vouchers.service.js';

export interface AccountInput {
  name: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  tin?: string | null;
  creditLimitMinor?: number | null;
  notes?: string | null;
}

export interface AgreementInput {
  name: string;
  model: CorporateAgreementEntity['model'];
  startsOn?: string | null;
  endsOn?: string | null;
  branchIds?: string[];
  billingBasis?: CorporateAgreementEntity['billingBasis'];
  paymentTermsDays?: number;
  unusedValuePolicy?: CorporateAgreementEntity['unusedValuePolicy'];
  allowanceMinor?: number | null;
  allowanceCarryOver?: boolean;
  creditLimitMinor?: number | null;
  accountingNote?: string | null;
}

export interface EmployeeInput {
  employeeRef: string;
  name: string;
  phone?: string | null;
  email?: string | null;
}

/** Changing any of these clears the "rules reviewed" mark, so a person confirms them again. */
const MONEY_RULES: (keyof AgreementInput)[] = ['model', 'billingBasis', 'paymentTermsDays', 'unusedValuePolicy', 'allowanceMinor', 'allowanceCarryOver', 'creditLimitMinor'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Transaction types the back office may record by hand (PAYMENT comes from settlements). */
const MANUAL_TX = new Set(['DEPOSIT', 'REFUND', 'ADJUSTMENT', 'RELEASE']);

/** Last day of a YYYY-MM month. */
export function monthEnd(period: string): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * What a company is billed for a set of redemptions, in till time order.
 * REDEEMED_AMOUNT: what was covered by the voucher (a flagged one the manager
 * decided to bill the company for: what the till took). FACE_VALUE: each
 * voucher's issued value, once, on its first billed use.
 */
export function billLines(
  basis: CorporateAgreementEntity['billingBasis'],
  rows: { redemptionId: string; voucherId: string; status: string; resolution: string | null; coveredMinor: number; appliedMinor: number; faceValueMinor: number }[],
  alreadyBilledVoucherIds: Set<string>,
): { redemptionId: string; redeemedMinor: number; billedMinor: number }[] {
  const billed = new Set(alreadyBilledVoucherIds);
  return rows.map((r) => {
    const redeemed = r.status === 'FLAGGED' && r.resolution === 'BILL_COMPANY' ? r.appliedMinor : r.coveredMinor;
    if (basis === 'REDEEMED_AMOUNT') return { redemptionId: r.redemptionId, redeemedMinor: redeemed, billedMinor: redeemed };
    const first = !billed.has(r.voucherId);
    billed.add(r.voucherId);
    return { redemptionId: r.redemptionId, redeemedMinor: redeemed, billedMinor: first ? r.faceValueMinor : 0 };
  });
}

/**
 * Corporate benefits: companies, agreements, employees, allowances and
 * settlements. Every rule that affects money is a setting the restaurant
 * reviews; DineFlow keeps the numbers apart (prepaid money held, value used,
 * amounts owed) and never decides tax treatment.
 */
@Injectable()
export class CorporateService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly vouchers: VouchersService,
  ) {}

  private async tz(tenantId: string): Promise<string> {
    return (await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId })).timeZone;
  }

  private async today(tenantId: string): Promise<string> {
    return localMoment(new Date(), await this.tz(tenantId)).date;
  }

  /** Corporate work is head-office work: staff limited to one branch only read it. */
  private assertHeadOffice(ctx: TenantContext) {
    if (ctx.branchId !== null) throw new ForbiddenException('Corporate accounts are managed by head office');
  }

  /* --------------------------------- accounts --------------------------------- */

  async listAccounts(ctx: TenantContext, q: { status?: string; search?: string }) {
    const qb = this.dataSource.getRepository(CorporateAccountEntity).createQueryBuilder('a').where('a."tenantId" = :t', { t: ctx.tenantId }).orderBy('a.name', 'ASC');
    if (q.status) qb.andWhere('a.status = :s', { s: q.status });
    if (q.search) qb.andWhere('a.name ILIKE :q', { q: `%${q.search.replace(/[%_]/g, '')}%` });
    const rows = await qb.getMany();
    const counts = rows.length
      ? ((await this.dataSource.query(
          `SELECT "accountId", count(*) FILTER (WHERE status = 'ACTIVE') AS active, count(*) AS total FROM corporate_agreement WHERE "tenantId" = $1 AND "accountId" = ANY($2) GROUP BY 1`,
          [ctx.tenantId, rows.map((r) => r.id)],
        )) as { accountId: string; active: string; total: string }[])
      : [];
    return rows.map((a) => {
      const c = counts.find((x) => x.accountId === a.id);
      return { ...a, activeAgreements: Number(c?.active ?? 0), agreements: Number(c?.total ?? 0) };
    });
  }

  async account(ctx: TenantContext, id: string, m: EntityManager = this.dataSource.manager): Promise<CorporateAccountEntity> {
    const a = await m.findOne(CorporateAccountEntity, { where: { tenantId: ctx.tenantId, id } });
    if (!a) throw new NotFoundException('Company not found');
    return a;
  }

  async getAccount(ctx: TenantContext, id: string) {
    const a = await this.account(ctx, id);
    const agreements = await this.dataSource.getRepository(CorporateAgreementEntity).find({ where: { tenantId: ctx.tenantId, accountId: id }, order: { createdAt: 'DESC' } });
    const employees = await this.dataSource.getRepository(CorporateEmployeeEntity).count({ where: { tenantId: ctx.tenantId, accountId: id, status: 'ACTIVE' } });
    return { ...a, agreements, activeEmployees: employees };
  }

  private cleanAccount(i: AccountInput) {
    const name = i.name?.trim();
    if (!name || name.length < 2) throw new BadRequestException('Give the company a name');
    if (i.creditLimitMinor !== undefined && i.creditLimitMinor !== null && (!Number.isSafeInteger(i.creditLimitMinor) || i.creditLimitMinor < 0)) throw new BadRequestException('Credit limit must be 0 or more');
    if (i.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email.trim())) throw new BadRequestException('Email address is not valid');
    return {
      name,
      contactName: i.contactName?.trim() || null,
      email: i.email?.trim().toLowerCase() || null,
      phone: i.phone?.trim() || null,
      address: i.address?.trim() || null,
      tin: i.tin?.trim() || null,
      creditLimitMinor: i.creditLimitMinor ?? null,
      notes: i.notes?.trim() || null,
    };
  }

  async createAccount(ctx: TenantContext, input: AccountInput) {
    this.assertHeadOffice(ctx);
    const clean = this.cleanAccount(input);
    const active = await this.dataSource.getRepository(CorporateAccountEntity).count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' } });
    await this.entitlements.assertLimit(ctx.tenantId, FeatureKey.VOUCHER_CORPORATE, FeatureLimit.MAX_CORPORATE_ACCOUNTS, 1, { current: active, label: 'corporate accounts' });
    if (await this.dataSource.getRepository(CorporateAccountEntity).exists({ where: { tenantId: ctx.tenantId, name: clean.name } })) throw new ConflictException('A company with this name already exists');
    return this.dataSource.transaction(async (m) => {
      const row = await m.save(CorporateAccountEntity, m.create(CorporateAccountEntity, { ...clean, tenantId: ctx.tenantId, status: 'ACTIVE', createdBy: ctx.staffMemberId }));
      await this.audit.record(ctx, { action: 'corporate_account.created', entityType: 'corporate_account', entityId: row.id, detail: { name: row.name, creditLimitMinor: row.creditLimitMinor } }, m);
      return row;
    });
  }

  async updateAccount(ctx: TenantContext, id: string, input: AccountInput) {
    this.assertHeadOffice(ctx);
    const a = await this.account(ctx, id);
    const clean = this.cleanAccount(input);
    if (clean.name !== a.name && (await this.dataSource.getRepository(CorporateAccountEntity).exists({ where: { tenantId: ctx.tenantId, name: clean.name } }))) throw new ConflictException('A company with this name already exists');
    const changed = Object.keys(clean).filter((k) => (clean as Record<string, unknown>)[k] !== (a as unknown as Record<string, unknown>)[k]);
    Object.assign(a, clean);
    return this.dataSource.transaction(async (m) => {
      const saved = await m.save(a);
      await this.audit.record(ctx, { action: 'corporate_account.updated', entityType: 'corporate_account', entityId: id, detail: { changed } }, m);
      return saved;
    });
  }

  async setAccountStatus(ctx: TenantContext, id: string, status: 'ACTIVE' | 'INACTIVE') {
    this.assertHeadOffice(ctx);
    const a = await this.account(ctx, id);
    if (a.status === status) return a;
    if (status === 'INACTIVE') {
      const live = await this.dataSource.getRepository(CorporateAgreementEntity).count({ where: { tenantId: ctx.tenantId, accountId: id, status: In(['ACTIVE', 'SUSPENDED']) } });
      if (live) throw new ConflictException('End this company’s agreements first');
    } else {
      const active = await this.dataSource.getRepository(CorporateAccountEntity).count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' } });
      await this.entitlements.assertLimit(ctx.tenantId, FeatureKey.VOUCHER_CORPORATE, FeatureLimit.MAX_CORPORATE_ACCOUNTS, 1, { current: active, label: 'corporate accounts' });
    }
    a.status = status;
    return this.dataSource.transaction(async (m) => {
      const saved = await m.save(a);
      await this.audit.record(ctx, { action: `corporate_account.${status === 'ACTIVE' ? 'activated' : 'deactivated'}`, entityType: 'corporate_account', entityId: id, detail: {} }, m);
      return saved;
    });
  }

  /* -------------------------------- agreements -------------------------------- */

  async agreement(ctx: TenantContext, id: string, m: EntityManager = this.dataSource.manager, lock = false): Promise<CorporateAgreementEntity> {
    const a = await m.findOne(CorporateAgreementEntity, { where: { tenantId: ctx.tenantId, id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!a) throw new NotFoundException('Agreement not found');
    return a;
  }

  async listAgreements(ctx: TenantContext, q: { accountId?: string; status?: string }) {
    const rows = await this.dataSource.getRepository(CorporateAgreementEntity).find({
      where: { tenantId: ctx.tenantId, ...(q.accountId ? { accountId: q.accountId } : {}), ...(q.status ? { status: q.status as CorporateAgreementEntity['status'] } : {}) },
      order: { createdAt: 'DESC' },
    });
    const accounts = new Map((await this.dataSource.getRepository(CorporateAccountEntity).find({ where: { tenantId: ctx.tenantId } })).map((a) => [a.id, a.name]));
    return rows.map((a) => ({ ...a, accountName: accounts.get(a.accountId) ?? null, rulesReviewed: !!a.rulesReviewedAt }));
  }

  async getAgreement(ctx: TenantContext, id: string) {
    const a = await this.agreement(ctx, id);
    const account = await this.account(ctx, a.accountId);
    const campaigns = await this.dataSource.getRepository(VoucherCampaignEntity).find({ where: { tenantId: ctx.tenantId, agreementId: id }, order: { createdAt: 'DESC' } });
    return { ...a, accountName: account.name, rulesReviewed: !!a.rulesReviewedAt, campaigns, summary: await this.summary(ctx, id) };
  }

  private async cleanAgreement(ctx: TenantContext, i: AgreementInput) {
    const name = i.name?.trim();
    if (!name || name.length < 2) throw new BadRequestException('Give the agreement a name');
    if (!['PREPAID', 'POSTPAID', 'MONTHLY_ALLOWANCE', 'EMPLOYEE_ALLOCATION'].includes(i.model)) throw new BadRequestException('Choose how the company pays');
    for (const d of [i.startsOn, i.endsOn]) if (d && !DATE.test(d)) throw new BadRequestException('Dates must be YYYY-MM-DD');
    if (i.startsOn && i.endsOn && i.endsOn < i.startsOn) throw new BadRequestException('The end date is before the start date');
    const branchIds = [...new Set(i.branchIds ?? [])];
    if (branchIds.length && (await this.dataSource.getRepository(BranchEntity).count({ where: { tenantId: ctx.tenantId, id: In(branchIds) } })) !== branchIds.length) throw new BadRequestException('Unknown branch');
    if (branchIds.length > 1) await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_MULTI_BRANCH);
    const terms = i.paymentTermsDays ?? 30;
    if (!Number.isInteger(terms) || terms < 0 || terms > 365) throw new BadRequestException('Payment terms must be 0 to 365 days');
    const allowance = i.allowanceMinor ?? null;
    if (i.model === 'MONTHLY_ALLOWANCE' && (!allowance || !Number.isSafeInteger(allowance) || allowance <= 0)) throw new BadRequestException('Give the monthly allowance per employee');
    if (i.model !== 'MONTHLY_ALLOWANCE' && allowance) throw new BadRequestException('Only a monthly allowance agreement has an allowance');
    if (i.creditLimitMinor !== undefined && i.creditLimitMinor !== null && (!Number.isSafeInteger(i.creditLimitMinor) || i.creditLimitMinor < 0)) throw new BadRequestException('Credit limit must be 0 or more');
    if ((i.model === 'MONTHLY_ALLOWANCE' || i.model === 'EMPLOYEE_ALLOCATION')) await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
    return {
      name,
      model: i.model,
      startsOn: i.startsOn ?? null,
      endsOn: i.endsOn ?? null,
      branchIds,
      billingBasis: i.billingBasis ?? 'REDEEMED_AMOUNT',
      paymentTermsDays: terms,
      unusedValuePolicy: i.unusedValuePolicy ?? 'KEEP_LIABILITY',
      allowanceMinor: allowance,
      allowanceCarryOver: i.model === 'MONTHLY_ALLOWANCE' ? (i.allowanceCarryOver ?? false) : false,
      creditLimitMinor: i.creditLimitMinor ?? null,
      accountingNote: i.accountingNote?.trim() || null,
    };
  }

  async createAgreement(ctx: TenantContext, accountId: string, input: AgreementInput) {
    this.assertHeadOffice(ctx);
    const account = await this.account(ctx, accountId);
    if (account.status !== 'ACTIVE') throw new ConflictException('This company is inactive');
    const clean = await this.cleanAgreement(ctx, input);
    return this.dataSource.transaction(async (m) => {
      const row = await m.save(CorporateAgreementEntity, m.create(CorporateAgreementEntity, { ...clean, tenantId: ctx.tenantId, accountId, status: 'DRAFT', createdBy: ctx.staffMemberId }));
      await this.audit.record(ctx, { action: 'corporate_agreement.created', entityType: 'corporate_agreement', entityId: row.id, detail: { accountId, model: row.model, billingBasis: row.billingBasis } }, m);
      return row;
    });
  }

  async updateAgreement(ctx: TenantContext, id: string, input: AgreementInput) {
    this.assertHeadOffice(ctx);
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, id, m, true);
      if (a.status === 'ENDED') throw new ConflictException('This agreement has ended');
      const clean = await this.cleanAgreement(ctx, input);
      if (clean.model !== a.model && a.status !== 'DRAFT') throw new ConflictException('How the company pays cannot change once the agreement has started; end it and make a new one');
      const rulesChanged = MONEY_RULES.filter((k) => JSON.stringify((clean as Record<string, unknown>)[k]) !== JSON.stringify((a as unknown as Record<string, unknown>)[k]));
      const changed = Object.keys(clean).filter((k) => JSON.stringify((clean as Record<string, unknown>)[k]) !== JSON.stringify((a as unknown as Record<string, unknown>)[k]));
      Object.assign(a, clean);
      if (rulesChanged.length) {
        a.rulesReviewedBy = null;
        a.rulesReviewedAt = null;
      }
      const saved = await m.save(a);
      await this.audit.record(ctx, { action: 'corporate_agreement.updated', entityType: 'corporate_agreement', entityId: id, detail: { changed, rulesChanged } }, m);
      return saved;
    });
  }

  /** A person confirms the money rules (how unused value, billing and allowances work). Needed before starting. */
  async reviewRules(ctx: TenantContext, id: string, note?: string | null) {
    this.assertHeadOffice(ctx);
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, id, m, true);
      a.rulesReviewedBy = ctx.staffMemberId;
      a.rulesReviewedAt = new Date();
      if (note?.trim()) a.accountingNote = note.trim();
      const saved = await m.save(a);
      await this.audit.record(ctx, { action: 'corporate_agreement.rules_reviewed', entityType: 'corporate_agreement', entityId: id, detail: { billingBasis: a.billingBasis, unusedValuePolicy: a.unusedValuePolicy, allowanceCarryOver: a.allowanceCarryOver, paymentTermsDays: a.paymentTermsDays } }, m);
      return saved;
    });
  }

  async setAgreementStatus(ctx: TenantContext, id: string, to: 'ACTIVE' | 'SUSPENDED' | 'ENDED', reason?: string | null) {
    this.assertHeadOffice(ctx);
    const allowed: Record<string, string[]> = { DRAFT: ['ACTIVE', 'ENDED'], ACTIVE: ['SUSPENDED', 'ENDED'], SUSPENDED: ['ACTIVE', 'ENDED'], ENDED: [] };
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, id, m, true);
      if (a.status === to) return a;
      if (!allowed[a.status]!.includes(to)) throw new ConflictException(`A ${a.status.toLowerCase()} agreement cannot be made ${to.toLowerCase()}`);
      if (to === 'ACTIVE') {
        if (!a.rulesReviewedAt) throw new ConflictException('Review and confirm the money rules before starting this agreement');
        const account = await this.account(ctx, a.accountId, m);
        if (account.status !== 'ACTIVE') throw new ConflictException('This company is inactive');
        await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_CORPORATE);
      }
      const from = a.status;
      a.status = to;
      const saved = await m.save(a);
      // Vouchers follow the agreement: suspended or ended means tills refuse them.
      if (to === 'SUSPENDED') await m.update(VoucherCampaignEntity, { tenantId: ctx.tenantId, agreementId: id, status: 'ACTIVE' }, { status: 'PAUSED' });
      if (to === 'ENDED') await m.update(VoucherCampaignEntity, { tenantId: ctx.tenantId, agreementId: id, status: In(['DRAFT', 'ACTIVE', 'PAUSED']) }, { status: 'ENDED' });
      await this.audit.record(ctx, { action: `corporate_agreement.${to.toLowerCase()}`, entityType: 'corporate_agreement', entityId: id, detail: { from, to, reason: reason?.trim() || null } }, m);
      return saved;
    });
  }

  /* ------------------------------ money and summary ----------------------------- */

  /**
   * The agreement's money, kept apart: prepaid money held for the company
   * (a liability), value used, amounts billed, paid and still owed, value on
   * vouchers not yet used. All figures are minor units.
   */
  async summary(ctx: TenantContext, agreementId: string) {
    const [tx] = (await this.dataSource.query(
      `SELECT coalesce(sum("amountMinor") FILTER (WHERE type = 'DEPOSIT'), 0) AS deposits,
              coalesce(sum("amountMinor") FILTER (WHERE type = 'REFUND'), 0) AS refunds,
              coalesce(sum("amountMinor") FILTER (WHERE type = 'ADJUSTMENT'), 0) AS adjustments,
              coalesce(sum("amountMinor") FILTER (WHERE type = 'RELEASE'), 0) AS released,
              coalesce(sum("amountMinor") FILTER (WHERE type = 'PAYMENT'), 0) AS payments
         FROM corporate_transaction WHERE "tenantId" = $1 AND "agreementId" = $2`,
      [ctx.tenantId, agreementId],
    )) as Record<string, string>[];
    const [used] = (await this.dataSource.query(
      `SELECT coalesce(sum(r."coveredMinor") FILTER (WHERE r.status = 'VALID'), 0) AS used,
              coalesce(sum(r."coveredMinor") FILTER (WHERE r.status = 'VALID' AND r."settlementId" IS NULL), 0) AS unbilled,
              count(*) FILTER (WHERE r.status = 'FLAGGED' AND r.resolution IS NULL) AS flagged
         FROM voucher_redemption r JOIN voucher_campaign c ON c.id = r."campaignId"
        WHERE r."tenantId" = $1 AND c."agreementId" = $2`,
      [ctx.tenantId, agreementId],
    )) as Record<string, string>[];
    const [out] = (await this.dataSource.query(
      `SELECT coalesce(sum(v."balanceMinor") FILTER (WHERE v.status IN ('ACTIVE', 'EXPIRED')), 0) AS outstanding,
              coalesce(sum(v."balanceMinor") FILTER (WHERE v.status = 'EXPIRED'), 0) AS expired,
              coalesce(sum(v."initialMinor"), 0) AS issued,
              count(*) AS vouchers
         FROM voucher v JOIN voucher_campaign c ON c.id = v."campaignId"
        WHERE v."tenantId" = $1 AND c."agreementId" = $2`,
      [ctx.tenantId, agreementId],
    )) as Record<string, string>[];
    const [st] = (await this.dataSource.query(
      `SELECT coalesce(sum("billedMinor") FILTER (WHERE status IN ('ISSUED', 'PAID')), 0) AS billed,
              coalesce(sum("prepaidAppliedMinor") FILTER (WHERE status IN ('DRAFT', 'ISSUED', 'PAID')), 0) AS "prepaidApplied",
              coalesce(sum("dueMinor") FILTER (WHERE status = 'ISSUED'), 0) AS owed,
              coalesce(sum("dueMinor") FILTER (WHERE status = 'ISSUED' AND "dueOn" < CURRENT_DATE), 0) AS overdue
         FROM corporate_settlement WHERE "tenantId" = $1 AND "agreementId" = $2`,
      [ctx.tenantId, agreementId],
    )) as Record<string, string>[];
    const n = (v: string | undefined) => Number(v ?? 0);
    const prepaidFunds = n(tx!.deposits) + n(tx!.refunds) + n(tx!.adjustments) + n(tx!.released);
    return {
      prepaidReceivedMinor: n(tx!.deposits),
      prepaidRefundedMinor: -n(tx!.refunds),
      prepaidReleasedMinor: -n(tx!.released),
      adjustmentsMinor: n(tx!.adjustments),
      /** Prepaid money still held for the company after value used (a liability, not income). */
      prepaidHeldMinor: prepaidFunds - n(used!.used),
      /** Prepaid money not yet drawn by a settlement. */
      prepaidUnappliedMinor: prepaidFunds - n(st!.prepaidApplied),
      usedMinor: n(used!.used),
      unbilledMinor: n(used!.unbilled),
      billedMinor: n(st!.billed),
      paidMinor: n(tx!.payments),
      /** Issued statements not yet paid (a receivable). */
      owedMinor: n(st!.owed),
      overdueMinor: n(st!.overdue),
      outstandingVoucherValueMinor: n(out!.outstanding),
      expiredVoucherValueMinor: n(out!.expired),
      issuedVoucherValueMinor: n(out!.issued),
      vouchers: n(out!.vouchers),
      flaggedRedemptions: n(used!.flagged),
    };
  }

  async listTransactions(ctx: TenantContext, agreementId: string) {
    await this.agreement(ctx, agreementId);
    return this.dataSource.getRepository(CorporateTransactionEntity).find({ where: { tenantId: ctx.tenantId, agreementId }, order: { occurredOn: 'DESC', createdAt: 'DESC' } });
  }

  /**
   * Money recorded by hand: DEPOSIT (prepaid money received), REFUND (given
   * back), ADJUSTMENT (correction, + or -), RELEASE (unused prepaid value the
   * restaurant decided to stop holding). Amounts are entered positive; the sign
   * follows the type.
   */
  async addTransaction(ctx: TenantContext, agreementId: string, input: { type: string; amountMinor: number; occurredOn?: string | null; reference?: string | null; note?: string | null; negative?: boolean }) {
    this.assertHeadOffice(ctx);
    if (!MANUAL_TX.has(input.type)) throw new BadRequestException('Choose deposit, refund, adjustment or release');
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new BadRequestException('Amount must be more than 0');
    if (input.occurredOn && !DATE.test(input.occurredOn)) throw new BadRequestException('Date must be YYYY-MM-DD');
    const note = input.note?.trim() || null;
    if ((input.type === 'ADJUSTMENT' || input.type === 'RELEASE' || input.type === 'REFUND') && !note) throw new BadRequestException('Add a note saying why');
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, agreementId, m, true);
      const prepaid = a.model !== 'POSTPAID';
      if (input.type === 'DEPOSIT' && !prepaid) throw new BadRequestException('A postpaid company pays settlements; record it with "Mark paid"');
      if (input.type === 'RELEASE' && a.unusedValuePolicy !== 'RELEASE_TO_INCOME') throw new ConflictException('This agreement keeps unused value for the company; change its rules (and review them) first');
      const sign = input.type === 'DEPOSIT' || (input.type === 'ADJUSTMENT' && !input.negative) ? 1 : -1;
      const amount = sign * input.amountMinor;
      if (sign < 0 && input.type !== 'ADJUSTMENT') {
        const s = await this.summary(ctx, agreementId);
        if (input.amountMinor > s.prepaidHeldMinor) throw new ConflictException(`Only ${minorToText(s.prepaidHeldMinor)} of prepaid money is held for this company`);
      }
      const row = await m.save(
        CorporateTransactionEntity,
        m.create(CorporateTransactionEntity, { tenantId: ctx.tenantId, agreementId, type: input.type as CorporateTransactionEntity['type'], amountMinor: amount, occurredOn: input.occurredOn ?? (await this.today(ctx.tenantId)), reference: input.reference?.trim() || null, note, createdBy: ctx.staffMemberId }),
      );
      await this.audit.record(ctx, { action: `corporate_transaction.${input.type.toLowerCase()}`, entityType: 'corporate_agreement', entityId: agreementId, detail: { transactionId: row.id, amountMinor: amount, reference: row.reference, note } }, m);
      return row;
    });
  }

  /* --------------------------------- employees -------------------------------- */

  async listEmployees(ctx: TenantContext, accountId: string, q: { status?: string; search?: string }) {
    await this.account(ctx, accountId);
    const qb = this.dataSource.getRepository(CorporateEmployeeEntity).createQueryBuilder('e').where('e."tenantId" = :t AND e."accountId" = :a', { t: ctx.tenantId, a: accountId }).orderBy('e.name', 'ASC');
    if (q.status) qb.andWhere('e.status = :s', { s: q.status });
    if (q.search) qb.andWhere('(e.name ILIKE :q OR e."employeeRef" ILIKE :q)', { q: `%${q.search.replace(/[%_]/g, '')}%` });
    return qb.getMany();
  }

  private cleanEmployee(i: EmployeeInput) {
    const ref = i.employeeRef?.trim();
    const name = i.name?.trim();
    if (!ref || ref.length > 40) throw new BadRequestException('Employee number is needed (up to 40 characters)');
    if (!name || name.length > 120) throw new BadRequestException('Employee name is needed');
    if (i.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email.trim())) throw new BadRequestException('Email address is not valid');
    return { employeeRef: ref, name, phone: i.phone?.trim() || null, email: i.email?.trim().toLowerCase() || null };
  }

  async addEmployee(ctx: TenantContext, accountId: string, input: EmployeeInput) {
    this.assertHeadOffice(ctx);
    await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
    await this.account(ctx, accountId);
    const clean = this.cleanEmployee(input);
    if (await this.dataSource.getRepository(CorporateEmployeeEntity).exists({ where: { tenantId: ctx.tenantId, accountId, employeeRef: clean.employeeRef } })) throw new ConflictException('This employee number is already on the list');
    return this.dataSource.transaction(async (m) => {
      const row = await m.save(CorporateEmployeeEntity, m.create(CorporateEmployeeEntity, { ...clean, tenantId: ctx.tenantId, accountId, status: 'ACTIVE' }));
      await this.audit.record(ctx, { action: 'corporate_employee.added', entityType: 'corporate_employee', entityId: row.id, detail: { accountId, employeeRef: row.employeeRef } }, m);
      return row;
    });
  }

  async updateEmployee(ctx: TenantContext, accountId: string, id: string, input: EmployeeInput & { status?: 'ACTIVE' | 'INACTIVE' }) {
    this.assertHeadOffice(ctx);
    const e = await this.dataSource.getRepository(CorporateEmployeeEntity).findOne({ where: { tenantId: ctx.tenantId, accountId, id } });
    if (!e) throw new NotFoundException('Employee not found');
    if (e.erasedAt) throw new ConflictException('This employee’s details were removed');
    const clean = this.cleanEmployee(input);
    if (clean.employeeRef !== e.employeeRef && (await this.dataSource.getRepository(CorporateEmployeeEntity).exists({ where: { tenantId: ctx.tenantId, accountId, employeeRef: clean.employeeRef } }))) throw new ConflictException('This employee number is already on the list');
    Object.assign(e, clean, input.status ? { status: input.status } : {});
    return this.dataSource.transaction(async (m) => {
      const saved = await m.save(e);
      await this.audit.record(ctx, { action: 'corporate_employee.updated', entityType: 'corporate_employee', entityId: id, detail: { status: saved.status } }, m);
      return saved;
    });
  }

  /** Removes an employee's personal details on request (also the name on their vouchers). Amounts and history stay. */
  async eraseEmployee(ctx: TenantContext, accountId: string, id: string) {
    this.assertHeadOffice(ctx);
    return this.dataSource.transaction(async (m) => {
      const e = await m.findOne(CorporateEmployeeEntity, { where: { tenantId: ctx.tenantId, accountId, id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Employee not found');
      if (e.erasedAt) return { ok: true };
      e.name = 'Removed';
      e.phone = null;
      e.email = null;
      e.employeeRef = `REMOVED-${e.id}`;
      e.status = 'INACTIVE';
      e.erasedAt = new Date();
      await m.save(e);
      await m.query(`UPDATE voucher SET "issuedTo" = NULL, "updatedAt" = now() WHERE "tenantId" = $1 AND "employeeId" = $2`, [ctx.tenantId, id]);
      await m.query(`UPDATE corporate_settlement_line l SET "employeeName" = NULL FROM voucher_redemption r JOIN voucher v ON v.id = r."voucherId" WHERE l."redemptionId" = r.id AND l."tenantId" = $1 AND v."employeeId" = $2`, [ctx.tenantId, id]);
      await this.audit.record(ctx, { action: 'corporate_employee.erased', entityType: 'corporate_employee', entityId: id, detail: { accountId } }, m);
      return { ok: true };
    });
  }

  /**
   * Adds or updates employees from a CSV (columns: employee number, name,
   * phone, email; a header row is skipped). Rows that cannot be read are
   * reported, the rest are saved. Employees not in the file are left alone.
   */
  async importEmployees(ctx: TenantContext, accountId: string, csv: string) {
    this.assertHeadOffice(ctx);
    await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
    await this.account(ctx, accountId);
    const lines = (csv ?? '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) throw new BadRequestException('The file is empty');
    if (lines.length > 5001) throw new BadRequestException('Upload at most 5000 employees at a time');
    const rows = lines.map(parseCsvLine);
    if (rows[0] && /employee|number|ref|name/i.test(rows[0].join(' ')) && !/\d/.test(rows[0][0] ?? '')) rows.shift();
    const errors: { row: number; message: string }[] = [];
    let added = 0;
    let updated = 0;
    await this.dataSource.transaction(async (m) => {
      const existing = new Map((await m.find(CorporateEmployeeEntity, { where: { tenantId: ctx.tenantId, accountId } })).map((e) => [e.employeeRef, e]));
      const seen = new Set<string>();
      for (const [i, r] of rows.entries()) {
        try {
          const clean = this.cleanEmployee({ employeeRef: r[0] ?? '', name: r[1] ?? '', phone: r[2] ?? null, email: r[3] ?? null });
          if (seen.has(clean.employeeRef)) throw new BadRequestException('This employee number appears twice in the file');
          seen.add(clean.employeeRef);
          const e = existing.get(clean.employeeRef);
          if (e) {
            if (e.erasedAt) throw new BadRequestException('This employee’s details were removed');
            Object.assign(e, clean, { status: 'ACTIVE' });
            await m.save(e);
            updated++;
          } else {
            await m.save(CorporateEmployeeEntity, m.create(CorporateEmployeeEntity, { ...clean, tenantId: ctx.tenantId, accountId, status: 'ACTIVE' }));
            added++;
          }
        } catch (err) {
          errors.push({ row: i + 1, message: (err as Error).message });
        }
      }
      await this.audit.record(ctx, { action: 'corporate_employee.imported', entityType: 'corporate_account', entityId: accountId, detail: { added, updated, errors: errors.length } }, m);
    });
    return { added, updated, errors };
  }

  /* -------------------------------- allocations ------------------------------- */

  private async employeeCampaign(ctx: TenantContext, a: CorporateAgreementEntity, campaignId: string, m: EntityManager) {
    const c = await m.findOne(VoucherCampaignEntity, { where: { tenantId: ctx.tenantId, id: campaignId } });
    if (!c || c.agreementId !== a.id) throw new BadRequestException('Choose a voucher campaign of this agreement');
    if (c.kind !== 'STORED_VALUE') throw new BadRequestException('Allowances need a campaign of vouchers with a value');
    if (c.status === 'ENDED' || c.archivedAt) throw new ConflictException('That campaign has ended');
    return c;
  }

  /** Postpaid: what the company may still use before reaching its credit limit (null: no limit). */
  private async creditLeft(ctx: TenantContext, a: CorporateAgreementEntity): Promise<number | null> {
    if (a.model === 'PREPAID') return null;
    const account = await this.account(ctx, a.accountId);
    const limit = a.creditLimitMinor ?? account.creditLimitMinor;
    if (limit === null) return null;
    const s = await this.summary(ctx, a.id);
    return limit - (s.owedMinor + s.unbilledMinor + s.outstandingVoucherValueMinor);
  }

  async listAllocations(ctx: TenantContext, agreementId: string, period?: string) {
    await this.agreement(ctx, agreementId);
    const rows = (await this.dataSource.query(
      `SELECT al.id, al.period, al."amountMinor"::bigint AS "amountMinor", al."carriedMinor"::bigint AS "carriedMinor", al.status, al."createdAt",
              e.id AS "employeeId", e.name AS "employeeName", e."employeeRef",
              v.id AS "voucherId", v.code, v.status AS "voucherStatus", v."balanceMinor"::bigint AS "balanceMinor", v."expiresOn"::text AS "expiresOn"
         FROM corporate_allocation al
         JOIN corporate_employee e ON e.id = al."employeeId"
         LEFT JOIN voucher v ON v.id = al."voucherId"
        WHERE al."tenantId" = $1 AND al."agreementId" = $2 ${period ? 'AND al.period = $3' : ''}
        ORDER BY al.period DESC, e.name`,
      period ? [ctx.tenantId, agreementId, period] : [ctx.tenantId, agreementId],
    )) as Record<string, unknown>[];
    return rows.map((r) => ({ ...r, amountMinor: Number(r.amountMinor), carriedMinor: Number(r.carriedMinor), balanceMinor: r.balanceMinor === null ? null : Number(r.balanceMinor), displayCode: r.code ? formatCode(String(r.code)) : null }));
  }

  /**
   * Monthly allowance run: one voucher per active employee for the month,
   * worth the allowance, valid to the month's last day. Safe to run again (an
   * employee who already has this month's voucher is skipped). With carry-over
   * on, last month's unused balance moves onto the new voucher.
   */
  async runMonthlyAllowance(ctx: TenantContext, agreementId: string, input: { period: string; campaignId: string }) {
    this.assertHeadOffice(ctx);
    await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
    if (!PERIOD.test(input.period)) throw new BadRequestException('Month must be YYYY-MM');
    const today = await this.today(ctx.tenantId);
    if (monthEnd(input.period) < today) throw new BadRequestException('That month has already ended');
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, agreementId, m, true);
      if (a.model !== 'MONTHLY_ALLOWANCE') throw new BadRequestException('Only a monthly allowance agreement has allowance runs');
      if (a.status !== 'ACTIVE') throw new ConflictException('Start the agreement first');
      const c = await this.employeeCampaign(ctx, a, input.campaignId, m);
      if (c.status !== 'ACTIVE') throw new ConflictException('Start the voucher campaign first');
      const employees = await m.find(CorporateEmployeeEntity, { where: { tenantId: ctx.tenantId, accountId: a.accountId, status: 'ACTIVE', erasedAt: IsNull() }, order: { name: 'ASC' } });
      const done = new Set((await m.find(CorporateAllocationEntity, { where: { tenantId: ctx.tenantId, agreementId, period: input.period } })).map((x) => x.employeeId));
      const todo = employees.filter((e) => !done.has(e.id));
      const prevPeriod = previousPeriod(input.period);
      let credit = await this.creditLeft(ctx, a);
      const made: string[] = [];
      let carriedTotal = 0;
      for (const e of todo) {
        let carried = 0;
        if (a.allowanceCarryOver) {
          const prev = await m.findOne(CorporateAllocationEntity, { where: { tenantId: ctx.tenantId, agreementId, employeeId: e.id, period: prevPeriod, status: 'ACTIVE' } });
          const pv = prev?.voucherId ? await m.findOne(VoucherEntity, { where: { tenantId: ctx.tenantId, id: prev.voucherId }, lock: { mode: 'pessimistic_write' } }) : null;
          if (pv && (pv.status === 'ACTIVE' || pv.status === 'EXPIRED') && pv.balanceMinor > 0) {
            carried = pv.balanceMinor;
            // The old voucher stops; its value moves onto the new one (both lines in the ledger).
            await m.save(VoucherLedgerEntity, m.create(VoucherLedgerEntity, { tenantId: ctx.tenantId, voucherId: pv.id, type: 'CANCEL', amountMinor: -carried, balanceAfterMinor: 0, key: `carry:${pv.id}`, actor: ctx.staffMemberId, occurredAt: new Date(), reason: `Carried over to ${input.period}` }));
            pv.balanceMinor = 0;
            pv.status = 'CANCELLED';
            pv.cancelReason = `Carried over to ${input.period}`;
            pv.cancelledAt = new Date();
            await m.save(pv);
          }
        }
        const value = a.allowanceMinor! + carried;
        if (credit !== null && value - carried > credit) break; // Credit limit reached: the rest are reported as not done.
        const [v] = await this.vouchers.insertVouchers(m, ctx, c, null, 1, {
          valueMinor: value,
          customerId: null,
          employeeId: e.id,
          issuedTo: e.name,
          note: `Allowance ${input.period}`,
          startsOn: null,
          expiresOn: c.expiresOn && c.expiresOn < monthEnd(input.period) ? c.expiresOn : monthEnd(input.period),
          lockedTerminalId: null,
        });
        await m.save(CorporateAllocationEntity, m.create(CorporateAllocationEntity, { tenantId: ctx.tenantId, agreementId, employeeId: e.id, period: input.period, amountMinor: value, carriedMinor: carried, voucherId: v!.id, status: 'ACTIVE', createdBy: ctx.staffMemberId }));
        if (credit !== null) credit -= value - carried;
        carriedTotal += carried;
        made.push(e.id);
      }
      await this.audit.record(ctx, { action: 'corporate_allocation.monthly_run', entityType: 'corporate_agreement', entityId: agreementId, detail: { period: input.period, campaignId: c.id, issued: made.length, skippedAlreadyDone: done.size, notDone: todo.length - made.length, carriedMinor: carriedTotal } }, m);
      return { period: input.period, issued: made.length, alreadyDone: employees.length - todo.length, notDone: todo.length - made.length, reason: todo.length > made.length ? 'CREDIT_LIMIT' : null, carriedMinor: carriedTotal };
    });
  }

  /** One-off allocations: a voucher of the given value for each chosen employee. */
  async allocate(ctx: TenantContext, agreementId: string, input: { campaignId: string; employeeIds: string[]; amountMinor: number; expiresOn?: string | null; note?: string | null }) {
    this.assertHeadOffice(ctx);
    await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new BadRequestException('Amount must be more than 0');
    const ids = [...new Set(input.employeeIds ?? [])];
    if (!ids.length || ids.length > 5000) throw new BadRequestException('Choose 1 to 5000 employees');
    if (input.expiresOn && (!DATE.test(input.expiresOn) || input.expiresOn < (await this.today(ctx.tenantId)))) throw new BadRequestException('The expiry date has already passed');
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, agreementId, m, true);
      if (a.status !== 'ACTIVE') throw new ConflictException('Start the agreement first');
      if (a.model === 'MONTHLY_ALLOWANCE') throw new BadRequestException('Use the monthly run for allowances');
      const c = await this.employeeCampaign(ctx, a, input.campaignId, m);
      if (c.status !== 'ACTIVE') throw new ConflictException('Start the voucher campaign first');
      if (input.expiresOn && c.expiresOn && input.expiresOn > c.expiresOn) throw new BadRequestException(`The campaign ends on ${c.expiresOn}`);
      const employees = await m.find(CorporateEmployeeEntity, { where: { tenantId: ctx.tenantId, accountId: a.accountId, id: In(ids), status: 'ACTIVE', erasedAt: IsNull() } });
      if (employees.length !== ids.length) throw new BadRequestException('Some employees are not active employees of this company');
      const credit = await this.creditLeft(ctx, a);
      if (credit !== null && input.amountMinor * employees.length > credit) throw new ConflictException(`This would go over the company’s credit limit (${minorToText(Math.max(0, credit))} left)`);
      const run = `ONCE-${Date.now().toString(36)}`.slice(0, 20);
      for (const e of employees) {
        const [v] = await this.vouchers.insertVouchers(m, ctx, c, null, 1, { valueMinor: input.amountMinor, customerId: null, employeeId: e.id, issuedTo: e.name, note: input.note?.trim() || null, startsOn: null, expiresOn: input.expiresOn ?? null, lockedTerminalId: null });
        await m.save(CorporateAllocationEntity, m.create(CorporateAllocationEntity, { tenantId: ctx.tenantId, agreementId, employeeId: e.id, period: run, amountMinor: input.amountMinor, carriedMinor: 0, voucherId: v!.id, status: 'ACTIVE', createdBy: ctx.staffMemberId }));
      }
      await this.audit.record(ctx, { action: 'corporate_allocation.allocated', entityType: 'corporate_agreement', entityId: agreementId, detail: { run, employees: employees.length, amountMinor: input.amountMinor, campaignId: c.id } }, m);
      return { run, issued: employees.length };
    });
  }

  /* -------------------------------- settlements ------------------------------- */

  async listSettlements(ctx: TenantContext, q: { agreementId?: string; status?: string }) {
    const rows = await this.dataSource.getRepository(CorporateSettlementEntity).find({
      where: { tenantId: ctx.tenantId, ...(q.agreementId ? { agreementId: q.agreementId } : {}), ...(q.status ? { status: q.status as CorporateSettlementEntity['status'] } : {}) },
      order: { createdAt: 'DESC' },
      take: 500,
    });
    const agreements = new Map((await this.dataSource.getRepository(CorporateAgreementEntity).find({ where: { tenantId: ctx.tenantId } })).map((a) => [a.id, a]));
    const accounts = new Map((await this.dataSource.getRepository(CorporateAccountEntity).find({ where: { tenantId: ctx.tenantId } })).map((a) => [a.id, a.name]));
    return rows.map((s) => {
      const a = agreements.get(s.agreementId);
      return { ...s, agreementName: a?.name ?? null, model: a?.model ?? null, accountName: a ? (accounts.get(a.accountId) ?? null) : null };
    });
  }

  async getSettlement(ctx: TenantContext, id: string) {
    const s = await this.dataSource.getRepository(CorporateSettlementEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!s) throw new NotFoundException('Settlement not found');
    const a = await this.agreement(ctx, s.agreementId);
    const account = await this.account(ctx, a.accountId);
    const lines = await this.dataSource.getRepository(CorporateSettlementLineEntity).find({ where: { tenantId: ctx.tenantId, settlementId: id }, order: { redeemedAt: 'ASC' } });
    return { ...s, agreement: { id: a.id, name: a.name, model: a.model, billingBasis: a.billingBasis, paymentTermsDays: a.paymentTermsDays }, account: { id: account.id, name: account.name, tin: account.tin, address: account.address, email: account.email }, lines: lines.map((l) => ({ ...l, displayCode: formatCode(l.voucherCode) })) };
  }

  /**
   * Drafts a statement for a period: every valid use of the agreement's
   * vouchers (and flagged ones a manager chose to bill to the company) not in
   * another statement. Lines are frozen copies. Prepaid agreements draw the
   * billed amount from prepaid money first.
   */
  async draftSettlement(ctx: TenantContext, agreementId: string, input: { periodFrom: string; periodTo: string; note?: string | null }) {
    this.assertHeadOffice(ctx);
    if (!DATE.test(input.periodFrom) || !DATE.test(input.periodTo) || input.periodTo < input.periodFrom) throw new BadRequestException('Choose a period (from and to dates)');
    const tz = await this.tz(ctx.tenantId);
    return this.dataSource.transaction(async (m) => {
      const a = await this.agreement(ctx, agreementId, m, true);
      if (a.status === 'DRAFT') throw new ConflictException('Start the agreement first');
      const rows = (await m.query(
        `SELECT r.id AS "redemptionId", r."voucherId", r.status, r.resolution, r."coveredMinor"::bigint AS "coveredMinor", r."appliedMinor"::bigint AS "appliedMinor",
                r."branchId", r."redeemedAt", v.code, v."initialMinor"::bigint AS "faceValueMinor", e.name AS "employeeName"
           FROM voucher_redemption r
           JOIN voucher_campaign c ON c.id = r."campaignId"
           JOIN voucher v ON v.id = r."voucherId"
           LEFT JOIN corporate_employee e ON e.id = v."employeeId"
          WHERE r."tenantId" = $1 AND c."agreementId" = $2 AND r."settlementId" IS NULL
            AND (r.status = 'VALID' OR (r.status = 'FLAGGED' AND r.resolution = 'BILL_COMPANY'))
            AND (r."redeemedAt" AT TIME ZONE $5)::date BETWEEN $3::date AND $4::date
          ORDER BY r."redeemedAt", r.id
          FOR UPDATE OF r`,
        [ctx.tenantId, agreementId, input.periodFrom, input.periodTo, tz],
      )) as { redemptionId: string; voucherId: string; status: string; resolution: string | null; coveredMinor: string; appliedMinor: string; branchId: string; redeemedAt: Date; code: string; faceValueMinor: string; employeeName: string | null }[];
      if (!rows.length) throw new ConflictException('Nothing to bill in this period');
      const billedBefore = new Set(
        ((await m.query(
          `SELECT DISTINCT r."voucherId" FROM corporate_settlement_line l JOIN corporate_settlement s ON s.id = l."settlementId" JOIN voucher_redemption r ON r.id = l."redemptionId"
            WHERE l."tenantId" = $1 AND s."agreementId" = $2 AND s.status <> 'VOID' AND l."billedMinor" > 0`,
          [ctx.tenantId, agreementId],
        )) as { voucherId: string }[]).map((x) => x.voucherId),
      );
      const bills = billLines(
        a.billingBasis,
        rows.map((r) => ({ redemptionId: r.redemptionId, voucherId: r.voucherId, status: r.status, resolution: r.resolution, coveredMinor: Number(r.coveredMinor), appliedMinor: Number(r.appliedMinor), faceValueMinor: Number(r.faceValueMinor) })),
        billedBefore,
      );
      const billed = bills.reduce((s, b) => s + b.billedMinor, 0);
      const redeemed = bills.reduce((s, b) => s + b.redeemedMinor, 0);
      const faceSeen = new Set<string>();
      const face = rows.reduce((s, r) => (faceSeen.has(r.voucherId) ? s : (faceSeen.add(r.voucherId), s + Number(r.faceValueMinor))), 0);
      let prepaidApplied = 0;
      if (a.model !== 'POSTPAID') {
        const sum = await this.summary(ctx, agreementId);
        prepaidApplied = Math.max(0, Math.min(billed, sum.prepaidUnappliedMinor));
      }
      // Numbers count up per restaurant and year, with no gaps between concurrent drafts.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`corporate-settlement:${ctx.tenantId}`]);
      const year = input.periodTo.slice(0, 4);
      const [{ n }] = (await m.query(`SELECT count(*) AS n FROM corporate_settlement WHERE "tenantId" = $1 AND number LIKE $2`, [ctx.tenantId, `CS-${year}-%`])) as [{ n: string }];
      const number = `CS-${year}-${String(Number(n) + 1).padStart(4, '0')}`;
      const s = await m.save(
        CorporateSettlementEntity,
        m.create(CorporateSettlementEntity, { tenantId: ctx.tenantId, agreementId, number, periodFrom: input.periodFrom, periodTo: input.periodTo, status: 'DRAFT', redemptions: rows.length, redeemedMinor: redeemed, faceValueMinor: face, billedMinor: billed, prepaidAppliedMinor: prepaidApplied, dueMinor: billed - prepaidApplied, note: input.note?.trim() || null, createdBy: ctx.staffMemberId }),
      );
      await m.save(
        CorporateSettlementLineEntity,
        rows.map((r, i) => m.create(CorporateSettlementLineEntity, { tenantId: ctx.tenantId, settlementId: s.id, redemptionId: r.redemptionId, voucherCode: r.code, employeeName: r.employeeName, branchId: r.branchId, redeemedAt: r.redeemedAt, redeemedMinor: bills[i]!.redeemedMinor, faceValueMinor: Number(r.faceValueMinor), billedMinor: bills[i]!.billedMinor })),
      );
      await m.update(VoucherRedemptionEntity, { tenantId: ctx.tenantId, id: In(rows.map((r) => r.redemptionId)) }, { settlementId: s.id });
      await this.audit.record(ctx, { action: 'corporate_settlement.drafted', entityType: 'corporate_settlement', entityId: s.id, detail: { number, agreementId, periodFrom: input.periodFrom, periodTo: input.periodTo, billedMinor: billed, prepaidAppliedMinor: prepaidApplied } }, m);
      return s;
    });
  }

  private async settlementForChange(ctx: TenantContext, id: string, m: EntityManager) {
    this.assertHeadOffice(ctx);
    const s = await m.findOne(CorporateSettlementEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
    if (!s) throw new NotFoundException('Settlement not found');
    return s;
  }

  /** Sends the statement: from now on it never changes. The due date follows the agreement's payment terms. */
  async issueSettlement(ctx: TenantContext, id: string) {
    return this.dataSource.transaction(async (m) => {
      const s = await this.settlementForChange(ctx, id, m);
      if (s.status !== 'DRAFT') throw new ConflictException('Only a draft can be issued');
      const a = await this.agreement(ctx, s.agreementId, m);
      const today = await this.today(ctx.tenantId);
      s.status = s.dueMinor === 0 ? 'PAID' : 'ISSUED';
      s.issuedAt = new Date();
      s.dueOn = addDays(today, a.paymentTermsDays);
      if (s.status === 'PAID') s.paidAt = new Date();
      const saved = await m.save(s);
      await this.audit.record(ctx, { action: 'corporate_settlement.issued', entityType: 'corporate_settlement', entityId: id, detail: { number: s.number, dueMinor: s.dueMinor, dueOn: s.dueOn } }, m);
      return saved;
    });
  }

  /** The company paid what the statement says it owes. */
  async markSettlementPaid(ctx: TenantContext, id: string, input: { paidOn?: string | null; reference?: string | null; note?: string | null }) {
    if (input.paidOn && !DATE.test(input.paidOn)) throw new BadRequestException('Date must be YYYY-MM-DD');
    return this.dataSource.transaction(async (m) => {
      const s = await this.settlementForChange(ctx, id, m);
      if (s.status !== 'ISSUED') throw new ConflictException('Only an issued statement can be marked paid');
      s.status = 'PAID';
      s.paidAt = new Date();
      const saved = await m.save(s);
      await m.save(CorporateTransactionEntity, m.create(CorporateTransactionEntity, { tenantId: ctx.tenantId, agreementId: s.agreementId, type: 'PAYMENT', amountMinor: s.dueMinor, occurredOn: input.paidOn ?? (await this.today(ctx.tenantId)), settlementId: s.id, reference: input.reference?.trim() || null, note: input.note?.trim() || null, createdBy: ctx.staffMemberId }));
      await this.audit.record(ctx, { action: 'corporate_settlement.paid', entityType: 'corporate_settlement', entityId: id, detail: { number: s.number, amountMinor: s.dueMinor, reference: input.reference ?? null } }, m);
      return saved;
    });
  }

  /** Cancels a draft or an issued statement that was wrong; its uses can be billed again. A paid one cannot be voided. */
  async voidSettlement(ctx: TenantContext, id: string, reason: string) {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Give a reason');
    return this.dataSource.transaction(async (m) => {
      const s = await this.settlementForChange(ctx, id, m);
      if (s.status === 'PAID') throw new ConflictException('A paid statement cannot be voided; record a refund or adjustment instead');
      if (s.status === 'VOID') return s;
      s.status = 'VOID';
      s.note = [s.note, `Voided: ${why}`].filter(Boolean).join(' | ').slice(0, 300);
      const saved = await m.save(s);
      await m.update(VoucherRedemptionEntity, { tenantId: ctx.tenantId, settlementId: id }, { settlementId: null });
      await this.audit.record(ctx, { action: 'corporate_settlement.voided', entityType: 'corporate_settlement', entityId: id, detail: { number: s.number, reason: why } }, m);
      return saved;
    });
  }

  /** The statement's lines as CSV (opens in Excel). */
  async settlementCsv(ctx: TenantContext, id: string): Promise<{ filename: string; body: string }> {
    const s = await this.getSettlement(ctx, id);
    const branches = new Map((await this.dataSource.getRepository(BranchEntity).find({ where: { tenantId: ctx.tenantId } })).map((b) => [b.id, b.name]));
    const head = ['Statement', 'Company', 'Voucher', 'Employee', 'Branch', 'Used at', 'Amount used', 'Face value', 'Billed'];
    const lines = s.lines.map((l) => [s.number, s.account.name, l.displayCode, l.employeeName ?? '', branches.get(l.branchId) ?? l.branchId, new Date(l.redeemedAt).toISOString(), minorToText(l.redeemedMinor), minorToText(l.faceValueMinor), minorToText(l.billedMinor)]);
    const totals = [['', '', '', '', '', 'Total billed', '', '', minorToText(s.billedMinor)], ['', '', '', '', '', 'From prepaid money', '', '', minorToText(s.prepaidAppliedMinor)], ['', '', '', '', '', 'To pay', '', '', minorToText(s.dueMinor)]];
    const body = '﻿' + [head, ...lines, ...totals].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    await this.audit.record(ctx, { action: 'corporate_settlement.exported', entityType: 'corporate_settlement', entityId: id, detail: { number: s.number, lines: s.lines.length } });
    return { filename: `${s.number}.csv`, body };
  }
}

function previousPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** One CSV line: commas, and quotes around values that hold commas or quotes. */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
