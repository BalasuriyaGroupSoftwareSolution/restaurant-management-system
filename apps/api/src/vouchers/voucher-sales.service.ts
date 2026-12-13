import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { localMoment } from '@dineflow/promotion-core';
import { FeatureKey, type TillVoucherSaleCampaign } from '@dineflow/shared-types';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { AuditLogEntity } from '../audit/audit-log.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { VoucherCampaignEntity, VoucherEntity, VoucherSaleEntity } from './entities/voucher.entities.js';
import { featuresFor } from './voucher-rules.js';
import { VouchersService } from './vouchers.service.js';

/** Oldest till time accepted for a sale: a till clock far off is not trusted. */
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

/**
 * Gift vouchers sold on a till. Always online: the Cloud makes the code, so
 * two tills can never sell the same one. The money the till takes is owed
 * to the customer until the voucher is used (the voucher's ISSUE ledger line
 * holds the value); it is not a sale and has no tax here. Selling again with
 * the same saleId returns the same voucher, so a lost answer is safe to retry.
 */
@Injectable()
export class VoucherSalesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly vouchers: VouchersService,
    private readonly entitlements: EntitlementsService,
  ) {}

  private async today(tenantId: string): Promise<string> {
    const t = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    return localMoment(new Date(), t.timeZone).date;
  }

  /** Campaigns this till may sell, for the till's feed. Empty unless gift vouchers are in the plan. */
  async saleCampaigns(terminal: TerminalEntity): Promise<TillVoucherSaleCampaign[]> {
    if (!(await this.entitlements.has(terminal.tenantId, FeatureKey.VOUCHER_GIFT_CARD))) return [];
    const today = await this.today(terminal.tenantId);
    const rows = await this.dataSource.getRepository(VoucherCampaignEntity).find({ where: { tenantId: terminal.tenantId, status: 'ACTIVE', tillSale: true }, order: { name: 'ASC' } });
    return rows
      .filter((c) => !c.archivedAt && c.kind === 'STORED_VALUE' && (!c.branchIds?.length || c.branchIds.includes(terminal.branchId)) && (!c.startsOn || c.startsOn <= today) && (!c.expiresOn || c.expiresOn >= today))
      .map((c) => ({ id: c.id, name: c.name, faceValueMinor: c.faceValueMinor, expiresOn: c.expiresOn, partialUse: c.partialUse }));
  }

  async sell(terminal: TerminalEntity, input: { saleId: string; campaignId: string; amountMinor: number; method: 'CASH' | 'CARD'; staffMemberId?: string | null; shiftId?: string | null; issuedTo?: string | null; soldAt?: string }) {
    const repeat = await this.dataSource.getRepository(VoucherSaleEntity).findOne({ where: { tenantId: terminal.tenantId, posSaleId: input.saleId } });
    if (repeat) return this.answer(terminal, repeat);

    const c = await this.dataSource.getRepository(VoucherCampaignEntity).findOne({ where: { tenantId: terminal.tenantId, id: input.campaignId } });
    if (!c || c.archivedAt) throw new NotFoundException('Voucher campaign not found');
    if (!c.tillSale || c.kind !== 'STORED_VALUE') throw new ForbiddenException('This voucher cannot be sold on the till');
    if (c.status !== 'ACTIVE') throw new ConflictException('This voucher campaign is not running');
    if (c.branchIds?.length && !c.branchIds.includes(terminal.branchId)) throw new ForbiddenException('This voucher is not sold at this branch');
    for (const key of featuresFor(c)) await this.entitlements.assert(terminal.tenantId, key);
    if (c.faceValueMinor !== null && input.amountMinor !== c.faceValueMinor) throw new BadRequestException(`This voucher is sold for its value only (${c.faceValueMinor})`);
    const soldAt = input.soldAt ? new Date(input.soldAt) : new Date();
    if (Number.isNaN(soldAt.getTime()) || Math.abs(soldAt.getTime() - Date.now()) > MAX_CLOCK_SKEW_MS) throw new BadRequestException('The till clock is wrong; check the date and time');

    const extra = await this.vouchers.cleanIssue({ tenantId: terminal.tenantId }, c, { valueMinor: input.amountMinor, issuedTo: input.issuedTo ?? null, note: 'Sold on the till' });
    try {
      return await this.dataSource.transaction(async (m) => {
        const [v] = await this.vouchers.insertVouchers(m, { tenantId: terminal.tenantId, staffMemberId: null as unknown as string }, c, null, 1, extra);
        const sale = await m.save(
          VoucherSaleEntity,
          m.create(VoucherSaleEntity, {
            tenantId: terminal.tenantId,
            posSaleId: input.saleId,
            campaignId: c.id,
            voucherId: v!.id,
            branchId: terminal.branchId,
            terminalId: terminal.id,
            staffMemberId: input.staffMemberId ?? null,
            shiftId: input.shiftId ?? null,
            method: input.method,
            amountMinor: input.amountMinor,
            soldAt,
            status: 'VALID',
          }),
        );
        await m.save(
          m.create(AuditLogEntity, {
            tenantId: terminal.tenantId,
            action: 'voucher.sold_on_till',
            entityType: 'voucher',
            entityId: v!.id,
            staffMemberId: null,
            terminalId: terminal.id,
            detail: { saleId: input.saleId, campaignId: c.id, amountMinor: input.amountMinor, method: input.method, tillStaffId: input.staffMemberId ?? null, last4: v!.code.slice(-4) },
          }),
        );
        return this.present(v!, c, sale, await this.today(terminal.tenantId));
      });
    } catch (e) {
      // Two sends of the same sale at once: the second hits the unique key; answer with the first.
      const again = await this.dataSource.getRepository(VoucherSaleEntity).findOne({ where: { tenantId: terminal.tenantId, posSaleId: input.saleId } });
      if (again) return this.answer(terminal, again);
      throw e;
    }
  }

  /**
   * Takes back a sale (wrong amount, customer changed their mind). Only while
   * the voucher is untouched: once any of it is used, the restaurant refunds
   * through Cloud instead. Safe to send again; a sale the Cloud never got is
   * answered as already undone.
   */
  async voidSale(terminal: TerminalEntity, saleId: string, reason: string, staffMemberId?: string | null) {
    const why = reason.trim();
    if (why.length < 3) throw new BadRequestException('Give a reason');
    return this.dataSource.transaction(async (m) => {
      const sale = await m.findOne(VoucherSaleEntity, { where: { tenantId: terminal.tenantId, posSaleId: saleId }, lock: { mode: 'pessimistic_write' } });
      if (!sale) return { ok: true, voided: false, notFound: true };
      if (sale.terminalId !== terminal.id) throw new ForbiddenException('Only the till that sold the voucher can take the sale back');
      if (sale.status === 'VOIDED') return { ok: true, voided: true };
      const v = await m.findOne(VoucherEntity, { where: { tenantId: terminal.tenantId, id: sale.voucherId }, lock: { mode: 'pessimistic_write' } });
      if (!v) throw new NotFoundException('Voucher not found');
      if (v.usesCount > 0 || v.balanceMinor !== v.initialMinor || (v.status !== 'ACTIVE' && v.status !== 'CANCELLED')) throw new ConflictException('This voucher has already been used, so the sale cannot be taken back on the till. A manager can refund it in Cloud.');
      const c = await m.findOneOrFail(VoucherCampaignEntity, { where: { tenantId: terminal.tenantId, id: v.campaignId } });
      if (v.status === 'ACTIVE') await this.vouchers.cancelOne(m, { tenantId: terminal.tenantId, staffMemberId: null }, v, c, `Sale taken back on the till: ${why}`);
      sale.status = 'VOIDED';
      sale.voidedAt = new Date();
      sale.voidReason = why;
      await m.save(sale);
      await m.save(
        m.create(AuditLogEntity, {
          tenantId: terminal.tenantId,
          action: 'voucher.sale_voided',
          entityType: 'voucher',
          entityId: v.id,
          staffMemberId: null,
          terminalId: terminal.id,
          detail: { saleId, amountMinor: sale.amountMinor, method: sale.method, reason: why, tillStaffId: staffMemberId ?? null },
        }),
      );
      return { ok: true, voided: true };
    });
  }

  private async answer(terminal: TerminalEntity, sale: VoucherSaleEntity) {
    const v = await this.dataSource.getRepository(VoucherEntity).findOneOrFail({ where: { tenantId: terminal.tenantId, id: sale.voucherId } });
    const c = await this.dataSource.getRepository(VoucherCampaignEntity).findOneOrFail({ where: { tenantId: terminal.tenantId, id: sale.campaignId } });
    return this.present(v, c, sale, await this.today(terminal.tenantId));
  }

  private present(v: VoucherEntity, c: VoucherCampaignEntity, sale: VoucherSaleEntity, today: string) {
    const p = this.vouchers.present(v, c, today);
    return {
      saleId: sale.posSaleId,
      status: sale.status,
      voucherId: v.id,
      code: p.code,
      displayCode: p.displayCode,
      qrPayload: p.qrPayload,
      campaignName: c.name,
      amountMinor: sale.amountMinor,
      balanceMinor: v.balanceMinor,
      expiresOn: p.expiresOn,
      partialUse: c.partialUse,
    };
  }
}
