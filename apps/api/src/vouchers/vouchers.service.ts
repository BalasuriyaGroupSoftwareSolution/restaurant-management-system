import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In, type EntityManager } from 'typeorm';
import { localMoment, PromotionStatus } from '@dineflow/promotion-core';
import { formatCode, generateCode, normalisePrefix, parseCode, qrPayload } from '@dineflow/voucher-core';
import { FeatureKey, FeatureLimit } from '@dineflow/shared-types';
import { ENV_KEYS } from '../config/env.keys.js';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { PromotionEntity } from '../promotions/entities/promotion.entity.js';
import { generateShortId } from '../utils/id-generator.util.js';
import {
  CorporateAgreementEntity,
  CorporateEmployeeEntity,
  VoucherBatchEntity,
  VoucherCampaignEntity,
  VoucherEntity,
  VoucherLedgerEntity,
  VoucherRedemptionEntity,
} from './entities/voucher.entities.js';
import { codeHash, csvCell, featuresFor, minorToText, shownStatus } from './voucher-rules.js';

export interface CampaignInput {
  name: string;
  description?: string | null;
  kind: 'DISCOUNT' | 'STORED_VALUE';
  purpose?: 'GENERAL' | 'GIFT' | 'PROMOTION' | 'CORPORATE' | 'EMPLOYEE';
  funding?: 'FREE' | 'PREPAID' | 'POSTPAID';
  promotionId?: string | null;
  agreementId?: string | null;
  faceValueMinor?: number | null;
  branchIds?: string[];
  productIds?: string[];
  categoryIds?: string[];
  minBillMinor?: number;
  maxPerVisitMinor?: number | null;
  partialUse?: boolean;
  maxUses?: number | null;
  startsOn?: string | null;
  expiresOn?: string | null;
  offlinePolicy?: 'ONLINE_ONLY' | 'TERMINAL_LOCKED' | 'LIMITED' | 'TRUST';
  offlineLimitMinor?: number;
  taxTiming?: 'REDEMPTION' | 'SALE';
  reverseOnRefund?: boolean;
  codePrefix?: string | null;
  /** Tills may sell this campaign's vouchers (paid gift vouchers only). */
  tillSale?: boolean;
}

export interface IssueInput {
  valueMinor?: number | null;
  customerId?: string | null;
  employeeId?: string | null;
  issuedTo?: string | null;
  note?: string | null;
  startsOn?: string | null;
  expiresOn?: string | null;
  lockedTerminalId?: string | null;
}

export interface VoucherListQuery {
  campaignId?: string;
  batchId?: string;
  status?: string;
  code?: string;
  customerId?: string;
  employeeId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/** Rows inserted per statement when generating. */
const CHUNK = 500;
/** Most vouchers one request may make when the plan sets no batch limit. */
const HARD_BATCH_MAX = 20_000;
/** Codes that fit the coupon table too (^[A-Z0-9-]{3,32}$). */
const RULE_FIELDS_LOCKED_WHEN_USED = ['kind', 'purpose', 'promotionId', 'agreementId'] as const;

/**
 * Voucher campaigns, single and bulk voucher issue, cancellation, balance
 * correction, lists and exports (back office). Redemption is in
 * VoucherRedemptionService. Every change is in the audit log.
 */
@Injectable()
export class VouchersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly config: ConfigService,
  ) {}

  /* --------------------------------- helpers --------------------------------- */

  secret(): string {
    return this.config.get<string>('VOUCHER_CODE_SECRET') || this.config.getOrThrow<string>(ENV_KEYS.SHA_SECRET);
  }

  hash(tenantId: string, code: string): string {
    return codeHash(this.secret(), tenantId, code);
  }

  async today(tenantId: string): Promise<string> {
    const t = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    return localMoment(new Date(), t.timeZone).date;
  }

  async campaign(ctx: TenantContext, id: string, m: EntityManager = this.dataSource.manager, lock = false): Promise<VoucherCampaignEntity> {
    const c = await m.findOne(VoucherCampaignEntity, { where: { tenantId: ctx.tenantId, id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!c) throw new NotFoundException('Voucher campaign not found');
    this.assertBranchScope(ctx, c.branchIds);
    return c;
  }

  /** Staff limited to one branch only see and change campaigns for that branch alone. */
  private assertBranchScope(ctx: TenantContext, branchIds: string[]) {
    if (ctx.branchId === null) return;
    if (branchIds.length !== 1 || branchIds[0] !== ctx.branchId) throw new NotFoundException('Voucher campaign not found');
  }

  private async assertCampaignFeatures(ctx: TenantContext, c: Pick<VoucherCampaignEntity, 'kind' | 'purpose' | 'branchIds'>) {
    for (const key of featuresFor(c)) await this.entitlements.assert(ctx.tenantId, key);
    // A campaign across several branches is an Enterprise feature.
    const branches = c.branchIds.length > 0 ? c.branchIds.length : await this.dataSource.getRepository(BranchEntity).count({ where: { tenantId: ctx.tenantId, active: true } });
    if (branches > 1) {
      await this.entitlements.assert(ctx.tenantId, FeatureKey.VOUCHER_MULTI_BRANCH);
      const max = await this.entitlements.limit(ctx.tenantId, FeatureKey.VOUCHER_MULTI_BRANCH, FeatureLimit.MAX_BRANCHES);
      if (max !== null && branches > max) throw new ForbiddenException(`Your plan allows voucher campaigns across ${max} branches`);
    }
  }

  /* -------------------------------- campaigns -------------------------------- */

  async listCampaigns(ctx: TenantContext, q: { status?: string; purpose?: string; agreementId?: string; includeArchived?: boolean }) {
    const qb = this.dataSource
      .getRepository(VoucherCampaignEntity)
      .createQueryBuilder('c')
      .where('c."tenantId" = :t', { t: ctx.tenantId })
      .orderBy('c."createdAt"', 'DESC')
      .take(500);
    if (!q.includeArchived) qb.andWhere('c."archivedAt" IS NULL');
    if (q.status) qb.andWhere('c.status = :s', { s: q.status });
    if (q.purpose) qb.andWhere('c.purpose = :p', { p: q.purpose });
    if (q.agreementId) qb.andWhere('c."agreementId" = :a', { a: q.agreementId });
    if (ctx.branchId) qb.andWhere(`c."branchIds" = ARRAY[:b]::varchar[]`, { b: ctx.branchId });
    const rows = await qb.getMany();
    const counts = await this.campaignCounts(ctx.tenantId, rows.map((r) => r.id));
    return rows.map((c) => ({ ...c, counts: counts.get(c.id) ?? emptyCounts() }));
  }

  async getCampaign(ctx: TenantContext, id: string) {
    const c = await this.campaign(ctx, id);
    const counts = (await this.campaignCounts(ctx.tenantId, [id])).get(id) ?? emptyCounts();
    const batches = await this.dataSource.getRepository(VoucherBatchEntity).find({ where: { tenantId: ctx.tenantId, campaignId: id }, order: { createdAt: 'DESC' } });
    const promotion = c.promotionId ? await this.dataSource.getRepository(PromotionEntity).findOne({ where: { tenantId: ctx.tenantId, id: c.promotionId }, select: { id: true, name: true, status: true, type: true } }) : null;
    const agreement = c.agreementId ? await this.dataSource.getRepository(CorporateAgreementEntity).findOne({ where: { tenantId: ctx.tenantId, id: c.agreementId }, relations: { account: true } }) : null;
    return { ...c, counts, batches, promotion, agreement: agreement ? { id: agreement.id, name: agreement.name, model: agreement.model, accountName: agreement.account?.name ?? null } : null };
  }

  async createCampaign(ctx: TenantContext, input: CampaignInput) {
    const clean = await this.cleanCampaign(ctx, input, null);
    await this.assertCampaignFeatures(ctx, clean);
    return this.dataSource.transaction(async (m) => {
      const row = await m.save(VoucherCampaignEntity, m.create(VoucherCampaignEntity, { ...clean, tenantId: ctx.tenantId, status: 'DRAFT', createdBy: ctx.staffMemberId }));
      await this.audit.record(ctx, { action: 'voucher_campaign.created', entityType: 'voucher_campaign', entityId: row.id, detail: { name: row.name, kind: row.kind, purpose: row.purpose, funding: row.funding } }, m);
      return row;
    });
  }

  async updateCampaign(ctx: TenantContext, id: string, input: Partial<CampaignInput>) {
    return this.dataSource.transaction(async (m) => {
      const c = await this.campaign(ctx, id, m, true);
      if (c.status === 'ENDED' || c.archivedAt) throw new ConflictException('This campaign has ended and cannot be changed');
      const issued = await m.count(VoucherEntity, { where: { tenantId: ctx.tenantId, campaignId: id } });
      for (const f of RULE_FIELDS_LOCKED_WHEN_USED) {
        if (input[f] !== undefined && input[f] !== c[f] && issued > 0) throw new ConflictException(`${f} cannot change once vouchers have been issued`);
      }
      const merged: CampaignInput = { ...pickInput(c), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as CampaignInput;
      const clean = await this.cleanCampaign(ctx, merged, c.id);
      await this.assertCampaignFeatures(ctx, clean);
      const changed = Object.keys(clean).filter((k) => JSON.stringify((clean as Record<string, unknown>)[k]) !== JSON.stringify((c as unknown as Record<string, unknown>)[k]));
      Object.assign(c, clean);
      const saved = await m.save(c);
      await this.audit.record(ctx, { action: 'voucher_campaign.updated', entityType: 'voucher_campaign', entityId: id, detail: { changed } }, m);
      return saved;
    });
  }

  async setCampaignStatus(ctx: TenantContext, id: string, to: 'ACTIVE' | 'PAUSED' | 'ENDED') {
    const c = await this.campaign(ctx, id);
    const allowed: Record<string, string[]> = { DRAFT: ['ACTIVE', 'ENDED'], ACTIVE: ['PAUSED', 'ENDED'], PAUSED: ['ACTIVE', 'ENDED'], ENDED: [] };
    if (c.status === to) return c;
    if (!allowed[c.status]!.includes(to)) throw new ConflictException(`A ${c.status.toLowerCase()} campaign cannot be made ${to.toLowerCase()}`);
    if (to === 'ACTIVE') {
      await this.assertCampaignFeatures(ctx, c);
      const active = await this.dataSource.getRepository(VoucherCampaignEntity).count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' } });
      await this.entitlements.assertLimit(ctx.tenantId, FeatureKey.VOUCHER_BASIC, FeatureLimit.MAX_ACTIVE_CAMPAIGNS, 1, { current: active, label: 'active voucher campaigns' });
      if (c.kind === 'DISCOUNT') {
        const p = await this.dataSource.getRepository(PromotionEntity).findOne({ where: { tenantId: ctx.tenantId, id: c.promotionId! } });
        if (!p || p.archivedAt || p.status === PromotionStatus.Ended) throw new ConflictException('The promotion behind this campaign has ended');
      }
      if (c.agreementId) {
        const a = await this.dataSource.getRepository(CorporateAgreementEntity).findOne({ where: { tenantId: ctx.tenantId, id: c.agreementId } });
        if (!a || a.status !== 'ACTIVE') throw new ConflictException('Activate the corporate agreement first');
      }
    }
    return this.dataSource.transaction(async (m) => {
      const from = c.status;
      c.status = to;
      const saved = await m.save(c);
      await this.audit.record(ctx, { action: `voucher_campaign.${to.toLowerCase()}`, entityType: 'voucher_campaign', entityId: id, detail: { from, to } }, m);
      return saved;
    });
  }

  async archiveCampaign(ctx: TenantContext, id: string) {
    const c = await this.campaign(ctx, id);
    if (c.status === 'ACTIVE') throw new ConflictException('End the campaign before archiving it');
    c.archivedAt = new Date();
    if (c.status !== 'ENDED') c.status = 'ENDED';
    await this.dataSource.getRepository(VoucherCampaignEntity).save(c);
    await this.audit.record(ctx, { action: 'voucher_campaign.archived', entityType: 'voucher_campaign', entityId: id, detail: {} });
    return { ok: true };
  }

  private async cleanCampaign(ctx: TenantContext, i: CampaignInput, selfId: string | null): Promise<Omit<CampaignInput, 'purpose' | 'funding'> & Pick<VoucherCampaignEntity, 'purpose' | 'funding' | 'branchIds' | 'productIds' | 'categoryIds' | 'minBillMinor' | 'partialUse' | 'offlinePolicy' | 'offlineLimitMinor' | 'taxTiming' | 'reverseOnRefund' | 'kind' | 'tillSale'>> {
    const name = i.name?.trim();
    if (!name) throw new BadRequestException('Give the campaign a name');
    const kind = i.kind;
    let purpose = i.purpose ?? (kind === 'DISCOUNT' ? 'PROMOTION' : 'GENERAL');
    if (kind === 'DISCOUNT' && purpose !== 'PROMOTION' && purpose !== 'GENERAL') throw new BadRequestException('A discount voucher campaign is a promotion; corporate and gift vouchers hold a value');
    if (kind === 'STORED_VALUE' && purpose === 'PROMOTION') purpose = 'GENERAL';
    const dates = [i.startsOn, i.expiresOn].filter(Boolean) as string[];
    for (const d of dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('Dates must be YYYY-MM-DD');
    if (i.startsOn && i.expiresOn && i.expiresOn < i.startsOn) throw new BadRequestException('The expiry date is before the start date');
    if (!selfId && i.expiresOn && i.expiresOn < (await this.today(ctx.tenantId))) throw new BadRequestException('The expiry date has already passed');

    const branchIds = [...new Set(i.branchIds ?? [])];
    if (ctx.branchId !== null && (branchIds.length !== 1 || branchIds[0] !== ctx.branchId)) throw new ForbiddenException('You can only make campaigns for your own branch');
    if (branchIds.length) {
      const n = await this.dataSource.getRepository(BranchEntity).count({ where: { tenantId: ctx.tenantId, id: In(branchIds) } });
      if (n !== branchIds.length) throw new BadRequestException('Unknown branch');
    }
    const productIds = [...new Set(i.productIds ?? [])];
    const categoryIds = [...new Set(i.categoryIds ?? [])];
    if (productIds.length && (await this.dataSource.getRepository(ProductEntity).count({ where: { tenantId: ctx.tenantId, id: In(productIds) } })) !== productIds.length) throw new BadRequestException('Unknown menu item');
    if (categoryIds.length && (await this.dataSource.getRepository(MenuCategoryEntity).count({ where: { tenantId: ctx.tenantId, id: In(categoryIds) } })) !== categoryIds.length) throw new BadRequestException('Unknown category');

    let funding = i.funding ?? 'FREE';
    let promotionId: string | null = null;
    let agreementId: string | null = null;
    if (kind === 'DISCOUNT') {
      if (!i.promotionId) throw new BadRequestException('Choose the promotion this voucher gives (make it in Promotions with "Unique codes")');
      const p = await this.dataSource.getRepository(PromotionEntity).findOne({ where: { tenantId: ctx.tenantId, id: i.promotionId } });
      if (!p || p.archivedAt) throw new BadRequestException('Promotion not found');
      if (!p.uniqueCoupons) throw new BadRequestException('That promotion does not use unique codes. Edit it and choose "Unique codes" first.');
      const other = await this.dataSource.getRepository(VoucherCampaignEntity).findOne({ where: { tenantId: ctx.tenantId, promotionId: p.id } });
      if (other && other.id !== selfId) throw new ConflictException(`That promotion is already used by the campaign "${other.name}"`);
      promotionId = p.id;
      funding = 'FREE';
      if (productIds.length || categoryIds.length) throw new BadRequestException('Item limits of a discount voucher are set on its promotion');
    } else {
      if (i.faceValueMinor !== undefined && i.faceValueMinor !== null && (!Number.isInteger(i.faceValueMinor) || i.faceValueMinor <= 0)) throw new BadRequestException('Voucher value must be more than 0');
    }
    if (purpose === 'CORPORATE' || purpose === 'EMPLOYEE') {
      if (!i.agreementId) throw new BadRequestException('Choose the corporate agreement');
      const a = await this.dataSource.getRepository(CorporateAgreementEntity).findOne({ where: { tenantId: ctx.tenantId, id: i.agreementId } });
      if (!a || a.status === 'ENDED') throw new BadRequestException('Corporate agreement not found or ended');
      agreementId = a.id;
      funding = a.model === 'PREPAID' ? 'PREPAID' : 'POSTPAID';
      if (a.branchIds.length && branchIds.some((b) => !a.branchIds.includes(b))) throw new BadRequestException('A branch is not part of the agreement');
      if (a.branchIds.length && branchIds.length === 0) branchIds.push(...a.branchIds);
    } else if (i.agreementId) {
      throw new BadRequestException('Only corporate and employee campaigns have an agreement');
    }
    if (funding === 'POSTPAID' && !agreementId) throw new BadRequestException('Only corporate campaigns are billed to a company later');

    const offlinePolicy = kind === 'DISCOUNT' ? 'TRUST' : (i.offlinePolicy ?? (purpose === 'GIFT' ? 'ONLINE_ONLY' : 'LIMITED'));
    const offlineLimitMinor = kind === 'DISCOUNT' ? 0 : (i.offlineLimitMinor ?? (offlinePolicy === 'LIMITED' ? (i.faceValueMinor ?? 0) : 0));
    if (offlinePolicy === 'TRUST' && kind !== 'DISCOUNT' && funding !== 'FREE') throw new BadRequestException('"Trust offline" is only for free promotional vouchers; paid vouchers need a safer setting');
    if (!Number.isInteger(offlineLimitMinor) || offlineLimitMinor < 0) throw new BadRequestException('Offline limit must be 0 or more');
    if (i.maxUses !== undefined && i.maxUses !== null && (!Number.isInteger(i.maxUses) || i.maxUses < 1)) throw new BadRequestException('Uses per voucher must be 1 or more');
    // Selling on the till: a paid voucher with a value, not tied to a company.
    const tillSale = i.tillSale ?? false;
    if (tillSale && (kind !== 'STORED_VALUE' || funding !== 'PREPAID' || agreementId)) throw new BadRequestException('Only paid gift vouchers (with a value, paid for by the customer) can be sold on the till');
    const codePrefix = (() => {
      try {
        return normalisePrefix(i.codePrefix);
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
    })();
    return {
      name,
      description: i.description?.trim() || null,
      kind,
      purpose,
      funding,
      promotionId,
      agreementId,
      faceValueMinor: kind === 'DISCOUNT' ? null : (i.faceValueMinor ?? null),
      branchIds,
      productIds,
      categoryIds,
      minBillMinor: i.minBillMinor ?? 0,
      maxPerVisitMinor: i.maxPerVisitMinor ?? null,
      partialUse: kind === 'DISCOUNT' ? false : (i.partialUse ?? true),
      maxUses: kind === 'DISCOUNT' ? (i.maxUses ?? 1) : (i.maxUses ?? null),
      startsOn: i.startsOn ?? null,
      expiresOn: i.expiresOn ?? null,
      offlinePolicy,
      offlineLimitMinor,
      taxTiming: i.taxTiming ?? 'REDEMPTION',
      reverseOnRefund: i.reverseOnRefund ?? true,
      codePrefix,
      tillSale,
    };
  }

  /* ---------------------------------- issuing --------------------------------- */

  async issue(ctx: TenantContext, campaignId: string, input: IssueInput) {
    const c = await this.campaign(ctx, campaignId);
    await this.assertCampaignFeatures(ctx, c);
    const extra = await this.cleanIssue(ctx, c, input);
    return this.dataSource.transaction(async (m) => {
      const [v] = await this.insertVouchers(m, ctx, c, null, 1, extra);
      await this.audit.record(ctx, { action: 'voucher.issued', entityType: 'voucher', entityId: v!.id, detail: { campaignId, valueMinor: v!.initialMinor, customerId: v!.customerId, employeeId: v!.employeeId } }, m);
      return this.present(v!, c, await this.today(ctx.tenantId));
    });
  }

  /** Bulk generation (Enterprise or add-on). Plan limits: per batch and per month. */
  async generate(ctx: TenantContext, campaignId: string, input: IssueInput & { count: number; label?: string | null }) {
    const c = await this.campaign(ctx, campaignId);
    await this.assertCampaignFeatures(ctx, c);
    const count = input.count;
    if (!Number.isInteger(count) || count < 1 || count > HARD_BATCH_MAX) throw new BadRequestException(`Generate 1 to ${HARD_BATCH_MAX} vouchers at a time`);
    await this.entitlements.assertLimit(ctx.tenantId, FeatureKey.VOUCHER_BULK_GENERATION, FeatureLimit.MAX_BATCH_SIZE, count, { label: 'vouchers in one batch' });
    await this.entitlements.assertLimit(ctx.tenantId, FeatureKey.VOUCHER_BULK_GENERATION, FeatureLimit.MONTHLY_VOUCHERS, count, { monthlyMetric: 'vouchers', label: 'generated vouchers' });
    if (input.customerId || input.employeeId) throw new BadRequestException('Bulk vouchers are not for one person; issue a single voucher instead');
    const extra = await this.cleanIssue(ctx, c, input);
    return this.dataSource.transaction(async (m) => {
      const batch = await m.save(
        VoucherBatchEntity,
        m.create(VoucherBatchEntity, { tenantId: ctx.tenantId, campaignId, count, generated: 0, status: 'RUNNING', valueMinor: extra.valueMinor, expiresOn: extra.expiresOn, label: input.label?.trim() || null, requestedBy: ctx.staffMemberId }),
      );
      const rows = await this.insertVouchers(m, ctx, c, batch.id, count, extra);
      batch.generated = rows.length;
      batch.status = 'DONE';
      batch.finishedAt = new Date();
      await m.save(batch);
      await this.entitlements.addUsage(m, ctx.tenantId, FeatureKey.VOUCHER_BULK_GENERATION, 'vouchers', count);
      await this.audit.record(ctx, { action: 'voucher.batch_generated', entityType: 'voucher_batch', entityId: batch.id, detail: { campaignId, count, valueMinor: extra.valueMinor, expiresOn: extra.expiresOn } }, m);
      return { batch, sample: rows.slice(0, 5).map((v) => formatCode(v.code)) };
    });
  }

  async cleanIssue(ctx: Pick<TenantContext, 'tenantId'>, c: VoucherCampaignEntity, i: IssueInput) {
    if (c.status === 'ENDED' || c.archivedAt) throw new ConflictException('This campaign has ended');
    let valueMinor = 0;
    if (c.kind === 'STORED_VALUE') {
      valueMinor = i.valueMinor ?? c.faceValueMinor ?? 0;
      if (!Number.isInteger(valueMinor) || valueMinor <= 0) throw new BadRequestException('Give the voucher a value');
    } else if (i.valueMinor) {
      throw new BadRequestException('A discount voucher has no value of its own; its promotion sets the discount');
    }
    for (const d of [i.startsOn, i.expiresOn]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('Dates must be YYYY-MM-DD');
    if (i.expiresOn && c.expiresOn && i.expiresOn > c.expiresOn) throw new BadRequestException(`The campaign ends on ${c.expiresOn}; a voucher cannot last longer`);
    if (i.expiresOn && i.expiresOn < (await this.today(ctx.tenantId))) throw new BadRequestException('The expiry date has already passed');
    if (i.customerId) {
      const cu = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: i.customerId } });
      if (!cu || cu.status !== 'ACTIVE') throw new BadRequestException('Customer not found');
    }
    if (i.employeeId) {
      const e = await this.dataSource.getRepository(CorporateEmployeeEntity).findOne({ where: { tenantId: ctx.tenantId, id: i.employeeId } });
      if (!e || e.status !== 'ACTIVE') throw new BadRequestException('Employee not found');
      const a = c.agreementId ? await this.dataSource.getRepository(CorporateAgreementEntity).findOne({ where: { tenantId: ctx.tenantId, id: c.agreementId } }) : null;
      if (!a || a.accountId !== e.accountId) throw new BadRequestException('That employee does not work for this campaign’s company');
    }
    if (i.lockedTerminalId) {
      const n = await this.dataSource.query(`SELECT 1 FROM terminal WHERE "tenantId" = $1 AND id = $2`, [ctx.tenantId, i.lockedTerminalId]);
      if (!n.length) throw new BadRequestException('Till not found');
    }
    return {
      valueMinor,
      customerId: i.customerId ?? null,
      employeeId: i.employeeId ?? null,
      issuedTo: i.issuedTo?.trim() || null,
      note: i.note?.trim() || null,
      startsOn: i.startsOn ?? null,
      expiresOn: i.expiresOn ?? null,
      lockedTerminalId: i.lockedTerminalId ?? null,
    };
  }

  /**
   * Inserts `count` vouchers with new random codes, in chunks. A code that
   * clashes with an existing voucher, coupon or shared promotion code is
   * skipped and replaced (the unique indexes have the final say). Stored-value
   * vouchers get an ISSUE line; discount vouchers also get a coupon row, so
   * the promotion engine, till cache and redemption checks work unchanged.
   */
  async insertVouchers(m: EntityManager, ctx: Pick<TenantContext, 'tenantId' | 'staffMemberId'>, c: VoucherCampaignEntity, batchId: string | null, count: number, x: Awaited<ReturnType<VouchersService['cleanIssue']>>): Promise<VoucherEntity[]> {
    const out: VoucherEntity[] = [];
    let tries = 0;
    while (out.length < count) {
      if (++tries > 50) throw new ConflictException('Could not make enough different codes; try again');
      const want = Math.min(CHUNK, count - out.length);
      const codes = new Set<string>();
      while (codes.size < want) codes.add(generateCode(c.codePrefix));
      const list = [...codes];
      const clash = new Set(
        ((await m.query(
          `SELECT code FROM coupon WHERE "tenantId" = $1 AND code = ANY($2) UNION SELECT "couponCode" FROM promotion WHERE "tenantId" = $1 AND "couponCode" = ANY($2)`,
          [ctx.tenantId, list],
        )) as { code: string }[]).map((r) => r.code),
      );
      const fresh = list.filter((code) => !clash.has(code));
      if (!fresh.length) continue;
      const values: unknown[] = [];
      const tuples = fresh.map((code, i) => {
        const id = generateShortId();
        const b = i * 16;
        values.push(id, ctx.tenantId, c.id, batchId, code, this.hash(ctx.tenantId, code), x.valueMinor, x.valueMinor, x.customerId, x.employeeId, x.lockedTerminalId, x.startsOn, x.expiresOn, x.issuedTo, x.note, ctx.staffMemberId ?? null);
        return `(${Array.from({ length: 16 }, (_, k) => `$${b + k + 1}`).join(', ')})`;
      });
      const inserted = (await m.query(
        `INSERT INTO voucher (id, "tenantId", "campaignId", "batchId", code, "codeHash", "initialMinor", "balanceMinor", "customerId", "employeeId", "lockedTerminalId", "startsOn", "expiresOn", "issuedTo", note, "createdBy")
         VALUES ${tuples.join(', ')} ON CONFLICT DO NOTHING RETURNING id`,
        values,
      )) as { id: string }[];
      if (!inserted.length) continue;
      const rows = await m.find(VoucherEntity, { where: { tenantId: ctx.tenantId, id: In(inserted.map((r) => r.id)) } });
      if (c.kind === 'STORED_VALUE') {
        await m.query(
          `INSERT INTO voucher_ledger (id, "tenantId", "voucherId", type, "amountMinor", "balanceAfterMinor", key, actor, "occurredAt", reason)
           SELECT substr(md5(random()::text || v.id), 1, 12), v."tenantId", v.id, 'ISSUE', v."initialMinor", v."initialMinor", 'issue:' || v.id, v."createdBy", now(), NULL
             FROM voucher v WHERE v."tenantId" = $1 AND v.id = ANY($2)`,
          [ctx.tenantId, rows.map((r) => r.id)],
        );
      } else {
        await m.query(
          `INSERT INTO coupon (id, "tenantId", "promotionId", code, "customerId", "maxUses", "expiresOn", note, "createdBy")
           SELECT substr(md5(random()::text || v.id), 1, 12), v."tenantId", $3, v.code, v."customerId", $4, coalesce(v."expiresOn", $5::date), 'Voucher ' || v.id, v."createdBy"
             FROM voucher v WHERE v."tenantId" = $1 AND v.id = ANY($2)`,
          [ctx.tenantId, rows.map((r) => r.id), c.promotionId, c.maxUses ?? 1, c.expiresOn],
        );
      }
      out.push(...rows);
    }
    // Tills pick up new vouchers on their next pull.
    await m.query(`UPDATE voucher_campaign SET "updatedAt" = now() WHERE id = $1`, [c.id]);
    if (c.promotionId) await m.query(`UPDATE promotion SET "updatedAt" = now() WHERE id = $1`, [c.promotionId]);
    return out;
  }

  /* ---------------------------------- reading --------------------------------- */

  present(v: VoucherEntity, c: VoucherCampaignEntity, today: string) {
    return {
      id: v.id,
      code: v.code,
      displayCode: formatCode(v.code),
      qrPayload: qrPayload(v.code),
      campaignId: c.id,
      campaignName: c.name,
      kind: c.kind,
      purpose: c.purpose,
      status: shownStatus(v, c, today),
      initialMinor: v.initialMinor,
      balanceMinor: v.balanceMinor,
      usesCount: v.usesCount,
      maxUses: c.maxUses,
      customerId: v.customerId,
      employeeId: v.employeeId,
      lockedTerminalId: v.lockedTerminalId,
      startsOn: v.startsOn ?? c.startsOn,
      expiresOn: v.expiresOn ?? c.expiresOn,
      issuedTo: v.issuedTo,
      note: v.note,
      batchId: v.batchId,
      cancelReason: v.cancelReason,
      cancelledAt: v.cancelledAt,
      createdAt: v.createdAt,
    };
  }

  async list(ctx: TenantContext, q: VoucherListQuery) {
    const today = await this.today(ctx.tenantId);
    const qb = this.dataSource
      .getRepository(VoucherEntity)
      .createQueryBuilder('v')
      .innerJoinAndMapOne('v.campaign', VoucherCampaignEntity, 'c', 'c.id = v."campaignId"')
      .where('v."tenantId" = :t', { t: ctx.tenantId })
      .orderBy('v.createdAt', 'DESC')
      .addOrderBy('v.code', 'ASC')
      .take(Math.min(Math.max(q.limit ?? 100, 1), 500))
      .skip(Math.max(q.offset ?? 0, 0));
    if (ctx.branchId) qb.andWhere(`c."branchIds" = ARRAY[:b]::varchar[]`, { b: ctx.branchId });
    if (q.campaignId) qb.andWhere('v."campaignId" = :cid', { cid: q.campaignId });
    if (q.batchId) qb.andWhere('v."batchId" = :bid', { bid: q.batchId });
    if (q.customerId) qb.andWhere('v."customerId" = :cu', { cu: q.customerId });
    if (q.employeeId) qb.andWhere('v."employeeId" = :em', { em: q.employeeId });
    if (q.code) {
      const p = parseCode(q.code);
      qb.andWhere('v.code = :code', { code: p.ok ? p.code : q.code.trim().toUpperCase() });
    }
    if (q.search) qb.andWhere('(v."issuedTo" ILIKE :s OR v.note ILIKE :s OR v.code ILIKE :s)', { s: `%${q.search.replace(/[%_]/g, '')}%` });
    if (q.status === 'EXPIRED') qb.andWhere(`(v.status = 'EXPIRED' OR (v.status = 'ACTIVE' AND coalesce(v."expiresOn", c."expiresOn") < :today))`, { today });
    else if (q.status === 'ACTIVE') qb.andWhere(`v.status = 'ACTIVE' AND (coalesce(v."expiresOn", c."expiresOn") IS NULL OR coalesce(v."expiresOn", c."expiresOn") >= :today)`, { today });
    else if (q.status === 'UNUSED') qb.andWhere(`v.status = 'ACTIVE' AND v."usesCount" = 0 AND (coalesce(v."expiresOn", c."expiresOn") IS NULL OR coalesce(v."expiresOn", c."expiresOn") >= :today)`, { today });
    else if (q.status) qb.andWhere('v.status = :st', { st: q.status });
    const [rows, total] = await qb.getManyAndCount();
    return { total, items: rows.map((v) => this.present(v, (v as VoucherEntity & { campaign: VoucherCampaignEntity }).campaign, today)) };
  }

  async get(ctx: TenantContext, id: string) {
    const v = await this.dataSource.getRepository(VoucherEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!v) throw new NotFoundException('Voucher not found');
    const c = await this.campaign(ctx, v.campaignId);
    const [ledger, redemptions] = await Promise.all([
      this.dataSource.getRepository(VoucherLedgerEntity).find({ where: { tenantId: ctx.tenantId, voucherId: id }, order: { occurredAt: 'ASC', createdAt: 'ASC' } }),
      this.dataSource.getRepository(VoucherRedemptionEntity).find({ where: { tenantId: ctx.tenantId, voucherId: id }, order: { redeemedAt: 'ASC' } }),
    ]);
    let discountUses: unknown[] = [];
    if (c.kind === 'DISCOUNT') {
      discountUses = await this.dataSource.query(
        `SELECT r."salesOrderId", r."businessDate", r."discountMinor"::bigint AS "discountMinor", r.status, r.note FROM promotion_redemption r WHERE r."tenantId" = $1 AND r."couponCode" = $2 ORDER BY r."createdAt"`,
        [ctx.tenantId, v.code],
      );
    }
    return { ...this.present(v, c, await this.today(ctx.tenantId)), ledger, redemptions, discountUses };
  }

  /* ------------------------------ cancel / adjust ----------------------------- */

  async cancel(ctx: TenantContext, id: string, reason: string) {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Give a reason for cancelling');
    return this.dataSource.transaction(async (m) => {
      const v = await m.findOne(VoucherEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!v) throw new NotFoundException('Voucher not found');
      const c = await this.campaign(ctx, v.campaignId, m);
      if (v.status === 'CANCELLED') return { ok: true, cancelled: 0 };
      if (v.status === 'REDEEMED') throw new ConflictException('This voucher has been used up and cannot be cancelled');
      await this.cancelOne(m, ctx, v, c, why);
      await this.audit.record(ctx, { action: 'voucher.cancelled', entityType: 'voucher', entityId: id, detail: { code: v.code, reason: why, balanceMinor: v.balanceMinor } }, m);
      return { ok: true, cancelled: 1 };
    });
  }

  /** Cancels unused vouchers of a campaign or batch (or a list), with one reason. Used ones are left alone. */
  async bulkCancel(ctx: TenantContext, input: { campaignId?: string; batchId?: string; ids?: string[]; reason: string; includePartlyUsed?: boolean }) {
    const why = input.reason?.trim();
    if (!why) throw new BadRequestException('Give a reason for cancelling');
    if (!input.campaignId && !input.batchId && !input.ids?.length) throw new BadRequestException('Say which vouchers to cancel');
    return this.dataSource.transaction(async (m) => {
      const qb = m
        .getRepository(VoucherEntity)
        .createQueryBuilder('v')
        .setLock('pessimistic_write')
        .where('v."tenantId" = :t AND v.status = :s', { t: ctx.tenantId, s: 'ACTIVE' });
      if (input.campaignId) qb.andWhere('v."campaignId" = :c', { c: input.campaignId });
      if (input.batchId) qb.andWhere('v."batchId" = :b', { b: input.batchId });
      if (input.ids?.length) qb.andWhere('v.id IN (:...ids)', { ids: input.ids });
      if (!input.includePartlyUsed) qb.andWhere('v."usesCount" = 0');
      const rows = await qb.getMany();
      const campaigns = new Map<string, VoucherCampaignEntity>();
      for (const v of rows) {
        if (!campaigns.has(v.campaignId)) campaigns.set(v.campaignId, await this.campaign(ctx, v.campaignId, m));
        await this.cancelOne(m, ctx, v, campaigns.get(v.campaignId)!, why);
      }
      await this.audit.record(ctx, { action: 'voucher.bulk_cancelled', entityType: input.batchId ? 'voucher_batch' : 'voucher_campaign', entityId: input.batchId ?? input.campaignId ?? 'list', detail: { count: rows.length, reason: why, includePartlyUsed: !!input.includePartlyUsed } }, m);
      return { ok: true, cancelled: rows.length };
    });
  }

  async cancelOne(m: EntityManager, ctx: Pick<TenantContext, 'tenantId'> & { staffMemberId: string | null }, v: VoucherEntity, c: VoucherCampaignEntity, reason: string) {
    const before = v.balanceMinor;
    v.status = 'CANCELLED';
    v.cancelReason = reason;
    v.cancelledAt = new Date();
    v.balanceMinor = 0;
    await m.save(v);
    if (c.kind === 'STORED_VALUE') {
      await m.save(VoucherLedgerEntity, m.create(VoucherLedgerEntity, { tenantId: ctx.tenantId, voucherId: v.id, type: 'CANCEL', amountMinor: -before, balanceAfterMinor: 0, key: `cancel:${v.id}`, actor: ctx.staffMemberId, occurredAt: new Date(), reason }));
    } else {
      await m.query(`UPDATE coupon SET status = 'VOID', "voidedAt" = now() WHERE "tenantId" = $1 AND code = $2`, [ctx.tenantId, v.code]);
      if (c.promotionId) await m.query(`UPDATE promotion SET "updatedAt" = now() WHERE id = $1`, [c.promotionId]);
    }
    await m.query(`UPDATE voucher_campaign SET "updatedAt" = now() WHERE id = $1`, [c.id]);
  }

  /** Corrects a stored-value balance (manager), with a reason. Never above the value it was issued with. */
  async adjust(ctx: TenantContext, id: string, newBalanceMinor: number, reason: string) {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Give a reason for the correction');
    return this.dataSource.transaction(async (m) => {
      const v = await m.findOne(VoucherEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!v) throw new NotFoundException('Voucher not found');
      const c = await this.campaign(ctx, v.campaignId, m);
      if (c.kind !== 'STORED_VALUE') throw new BadRequestException('Only vouchers with a value have a balance');
      if (v.status === 'CANCELLED') throw new ConflictException('This voucher is cancelled');
      if (!Number.isInteger(newBalanceMinor) || newBalanceMinor < 0 || newBalanceMinor > v.initialMinor) throw new BadRequestException(`The balance must be between 0 and ${minorToText(v.initialMinor)}`);
      const delta = newBalanceMinor - v.balanceMinor;
      if (delta === 0) return this.present(v, c, await this.today(ctx.tenantId));
      v.balanceMinor = newBalanceMinor;
      v.status = newBalanceMinor === 0 ? 'REDEEMED' : v.status === 'REDEEMED' ? 'ACTIVE' : v.status;
      await m.save(v);
      await m.save(VoucherLedgerEntity, m.create(VoucherLedgerEntity, { tenantId: ctx.tenantId, voucherId: v.id, type: 'ADJUST', amountMinor: delta, balanceAfterMinor: newBalanceMinor, key: `adjust:${v.id}:${generateShortId()}`, actor: ctx.staffMemberId, occurredAt: new Date(), reason: why }));
      await m.query(`UPDATE voucher_campaign SET "updatedAt" = now() WHERE id = $1`, [c.id]);
      await this.audit.record(ctx, { action: 'voucher.adjusted', entityType: 'voucher', entityId: id, detail: { code: v.code, from: newBalanceMinor - delta, to: newBalanceMinor, reason: why } }, m);
      return this.present(v, c, await this.today(ctx.tenantId));
    });
  }

  /**
   * Daily: ACTIVE vouchers past their expiry become EXPIRED. Any balance stays
   * on the voucher (unused prepaid value is a liability until the restaurant
   * decides what to do with it), so the EXPIRE line moves no money.
   */
  async expireDue(now = new Date()): Promise<number> {
    const tenants = (await this.dataSource.query(`SELECT DISTINCT v."tenantId" AS id, t."timeZone" FROM voucher v JOIN tenant t ON t.id = v."tenantId" WHERE v.status = 'ACTIVE'`)) as { id: string; timeZone: string }[];
    let n = 0;
    for (const t of tenants) {
      const today = localMoment(now, t.timeZone).date;
      const rows = (await this.dataSource.query(
        `UPDATE voucher v SET status = 'EXPIRED', "updatedAt" = now() FROM voucher_campaign c
          WHERE c.id = v."campaignId" AND v."tenantId" = $1 AND v.status = 'ACTIVE' AND coalesce(v."expiresOn", c."expiresOn") < $2
          RETURNING v.id, v."balanceMinor"`,
        [t.id, today],
      )) as [{ id: string; balanceMinor: string }[], number] | { id: string; balanceMinor: string }[];
      const list = Array.isArray(rows[0]) ? (rows[0] as { id: string; balanceMinor: string }[]) : (rows as { id: string; balanceMinor: string }[]);
      for (const r of list) {
        await this.dataSource.query(
          `INSERT INTO voucher_ledger (id, "tenantId", "voucherId", type, "amountMinor", "balanceAfterMinor", key, "occurredAt", reason) VALUES ($1, $2, $3, 'EXPIRE', 0, $4, $5, now(), 'Expired') ON CONFLICT DO NOTHING`,
          [generateShortId(), t.id, r.id, Number(r.balanceMinor), `expire:${r.id}`],
        );
      }
      n += list.length;
    }
    return n;
  }

  /* ---------------------------------- exports --------------------------------- */

  /** CSV of a campaign's (or batch's) vouchers. Opens in Excel. Every download is logged. */
  async exportCsv(ctx: TenantContext, q: { campaignId?: string; batchId?: string }): Promise<{ filename: string; body: string }> {
    if (!q.campaignId && !q.batchId) throw new BadRequestException('Choose a campaign or batch');
    const filter = q.batchId ? { batchId: q.batchId } : { campaignId: q.campaignId! };
    const sample = await this.dataSource.getRepository(VoucherEntity).findOne({ where: { tenantId: ctx.tenantId, ...filter } });
    if (!sample) throw new NotFoundException('No vouchers found');
    const c = await this.campaign(ctx, sample.campaignId);
    const today = await this.today(ctx.tenantId);
    const rows = await this.dataSource.getRepository(VoucherEntity).find({ where: { tenantId: ctx.tenantId, ...filter }, order: { createdAt: 'ASC', code: 'ASC' } });
    const employees = await this.names(CorporateEmployeeEntity, ctx.tenantId, rows.map((r) => r.employeeId));
    const customers = await this.names(CustomerEntity, ctx.tenantId, rows.map((r) => r.customerId));
    const head = ['Code', 'Code (grouped)', 'QR / barcode text', 'Campaign', 'Type', 'Value', 'Balance', 'Uses', 'Status', 'Valid from', 'Expires', 'Issued to', 'Customer', 'Employee', 'Batch'];
    const lines = [head.map(csvCell).join(',')];
    for (const v of rows) {
      lines.push(
        [
          v.code,
          formatCode(v.code),
          qrPayload(v.code),
          c.name,
          c.kind === 'DISCOUNT' ? 'Discount' : 'Value',
          minorToText(v.initialMinor),
          minorToText(v.balanceMinor),
          v.usesCount,
          shownStatus(v, c, today),
          v.startsOn ?? c.startsOn ?? '',
          v.expiresOn ?? c.expiresOn ?? '',
          v.issuedTo ?? '',
          v.customerId ? (customers.get(v.customerId) ?? '') : '',
          v.employeeId ? (employees.get(v.employeeId) ?? '') : '',
          v.batchId ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    await this.audit.record(ctx, { action: 'voucher.exported', entityType: q.batchId ? 'voucher_batch' : 'voucher_campaign', entityId: q.batchId ?? q.campaignId!, detail: { rows: rows.length } });
    const safe = c.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'vouchers';
    // BOM so Excel reads UTF-8.
    return { filename: `vouchers-${safe}-${today}.csv`, body: `﻿${lines.join('\r\n')}\r\n` };
  }

  /** Vouchers for a print sheet (the controller renders them). */
  async forPrint(ctx: TenantContext, q: { campaignId?: string; batchId?: string; ids?: string[] }) {
    if (!q.campaignId && !q.batchId && !q.ids?.length) throw new BadRequestException('Choose a campaign, batch or vouchers');
    const where = { tenantId: ctx.tenantId, ...(q.batchId ? { batchId: q.batchId } : {}), ...(q.campaignId ? { campaignId: q.campaignId } : {}), ...(q.ids?.length ? { id: In(q.ids) } : {}) };
    const rows = await this.dataSource.getRepository(VoucherEntity).find({ where: { ...where, status: 'ACTIVE' }, order: { createdAt: 'ASC', code: 'ASC' }, take: 5000 });
    if (!rows.length) throw new NotFoundException('No active vouchers to print');
    const c = await this.campaign(ctx, rows[0]!.campaignId);
    if (rows.some((r) => r.campaignId !== c.id)) throw new BadRequestException('Print one campaign at a time');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    await this.audit.record(ctx, { action: 'voucher.printed', entityType: 'voucher_campaign', entityId: c.id, detail: { rows: rows.length, batchId: q.batchId ?? null } });
    const today = await this.today(ctx.tenantId);
    // Only what a printed voucher shows: never the stored hash.
    return { tenantName: tenant.name, campaign: { id: c.id, name: c.name, kind: c.kind, description: c.description, partialUse: c.partialUse, minBillMinor: c.minBillMinor }, vouchers: rows.map((v) => this.present(v, c, today)) };
  }

  private async names<T extends { id: string; name: string }>(entity: new () => T, tenantId: string, ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const rows = (await this.dataSource.getRepository(entity).find({ where: { tenantId, id: In(unique) } as never, select: { id: true, name: true } as never })) as T[];
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async campaignCounts(tenantId: string, ids: string[]) {
    const map = new Map<string, ReturnType<typeof emptyCounts>>();
    if (!ids.length) return map;
    const rows = (await this.dataSource.query(
      `SELECT v."campaignId" AS id,
              count(*)::int AS issued,
              count(*) FILTER (WHERE v.status = 'ACTIVE' AND v."usesCount" = 0)::int AS unused,
              count(*) FILTER (WHERE v."usesCount" > 0)::int AS used,
              count(*) FILTER (WHERE v.status = 'REDEEMED')::int AS "usedUp",
              count(*) FILTER (WHERE v.status = 'CANCELLED')::int AS cancelled,
              count(*) FILTER (WHERE v.status = 'EXPIRED')::int AS expired,
              coalesce(sum(v."initialMinor"), 0)::bigint AS "faceValueMinor",
              coalesce(sum(v."balanceMinor") FILTER (WHERE v.status IN ('ACTIVE', 'EXPIRED')), 0)::bigint AS "outstandingMinor"
         FROM voucher v WHERE v."tenantId" = $1 AND v."campaignId" = ANY($2) GROUP BY 1`,
      [tenantId, ids],
    )) as Record<string, string | number>[];
    for (const r of rows) {
      map.set(String(r.id), {
        issued: Number(r.issued),
        unused: Number(r.unused),
        used: Number(r.used),
        usedUp: Number(r.usedUp),
        cancelled: Number(r.cancelled),
        expired: Number(r.expired),
        faceValueMinor: Number(r.faceValueMinor),
        outstandingMinor: Number(r.outstandingMinor),
      });
    }
    return map;
  }
}

function emptyCounts() {
  return { issued: 0, unused: 0, used: 0, usedUp: 0, cancelled: 0, expired: 0, faceValueMinor: 0, outstandingMinor: 0 };
}

function pickInput(c: VoucherCampaignEntity): CampaignInput {
  return {
    name: c.name,
    description: c.description,
    kind: c.kind,
    purpose: c.purpose,
    funding: c.funding,
    promotionId: c.promotionId,
    agreementId: c.agreementId,
    faceValueMinor: c.faceValueMinor,
    branchIds: c.branchIds,
    productIds: c.productIds,
    categoryIds: c.categoryIds,
    minBillMinor: c.minBillMinor,
    maxPerVisitMinor: c.maxPerVisitMinor,
    partialUse: c.partialUse,
    maxUses: c.maxUses,
    startsOn: c.startsOn,
    expiresOn: c.expiresOn,
    offlinePolicy: c.offlinePolicy,
    offlineLimitMinor: c.offlineLimitMinor,
    taxTiming: c.taxTiming,
    reverseOnRefund: c.reverseOnRefund,
    codePrefix: c.codePrefix,
    tillSale: c.tillSale,
  };
}
