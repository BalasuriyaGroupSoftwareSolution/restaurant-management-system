import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, type EntityManager } from 'typeorm';
import {
  orderTaxInput,
  SyncPushStatus,
  type PosOrder,
  type PosShift,
  type SyncPushResponse,
  type SyncPushResult,
} from '@dineflow/shared-types';
import { calculateOrder, type CountryTaxPack, type OrderInput } from '@dineflow/tax-core';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { TAX_PACKS } from '../catalog/tax/tax-pack.service.js';
import { SalesOrderEntity, TaxCheck } from './entities/sales-order.entity.js';
import { SyncEventEntity } from './entities/sync-event.entity.js';
import { orderSnapshotProblem, shiftSnapshotProblem } from './order-snapshot.js';
import { TillShiftEntity } from './entities/till-shift.entity.js';
import { StaffTimeService } from '../staff-time/staff-time.service.js';
import type { SyncPushEventDto } from './sync-push.dto.js';
import { TaxDocumentService } from '../tax-documents/tax-document.service.js';
import { StockService } from '../back-office/stock.service.js';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { VoucherRedemptionService } from '../vouchers/voucher-redemption.service.js';
import { findCustomerForOrder } from '../customers/customer-records.js';
import { PromotionCheckService } from '../promotions/promotion-check.service.js';

/**
 * Receives the changes a till saved while it took orders (POST /sync/push).
 *
 * Each event is handled in its own transaction:
 * 1. It is written to `sync_event`. If that idempotency key is already there,
 *    this is a retry: nothing else happens and the answer is DUPLICATE.
 * 2. An order event updates `sales_order`, but only if it is newer than what
 *    the cloud has (higher version). An older one is kept in the log as STALE.
 * 3. The cloud recalculates the order's tax with the same country pack and
 *    flags any difference. A sale is never refused because of its totals.
 *
 * Tenant, branch and till always come from the device credentials.
 */
@Injectable()
export class SyncPushService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TenantEntity) private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(SalesOrderEntity) private readonly orders: Repository<SalesOrderEntity>,
    @InjectRepository(BranchEntity) private readonly branches: Repository<BranchEntity>,
    private readonly taxDocs: TaxDocumentService,
    private readonly stock: StockService,
    private readonly promotions: PromotionCheckService,
    private readonly customers: CustomerIntelligenceService,
    private readonly loyalty: LoyaltyService,
    private readonly vouchers: VoucherRedemptionService,
    private readonly staffTime: StaffTimeService,
  ) {}

  async push(terminal: TerminalEntity, events: SyncPushEventDto[]): Promise<SyncPushResponse> {
    const tenant = await this.tenants.findOneByOrFail({ id: terminal.tenantId });
    const pack = TAX_PACKS.get(tenant.countryCode) ?? null;
    const results: SyncPushResult[] = [];
    const synced = new Set<string>();
    for (const event of events) {
      const result = await this.applyWithRetry(terminal, pack, event, tenant.countryCode);
      results.push(result);
      if (result.status === SyncPushStatus.Applied && event.type.startsWith('order.')) synced.add(event.aggregateId);
    }
    // Tax invoices asked for at the till are issued once the paid order is here (Stage 10).
    // After the push transactions, so a problem issuing never stops a till uploading its sales.
    for (const posOrderId of synced) {
      await this.taxDocs.afterOrderSynced(terminal.tenantId, posOrderId);
      await this.stock.afterOrderSynced(terminal.tenantId, posOrderId); // Stage 11: recipes use up stock
      await this.customers.afterOrderSynced(terminal.tenantId, posOrderId); // customer figures and groups
      await this.loyaltyTier(terminal.tenantId, posOrderId);
    }
    return { results, serverTime: new Date().toISOString() };
  }

  /** After the customer's figures change, their loyalty tier may change too. */
  private async loyaltyTier(tenantId: string, posOrderId: string) {
    try {
      const [r] = (await this.dataSource.query(`SELECT "customerId" FROM sales_order WHERE "tenantId" = $1 AND "posOrderId" = $2`, [tenantId, posOrderId])) as { customerId: string | null }[];
      if (r?.customerId) await this.loyalty.refreshTiers(tenantId, [r.customerId]);
    } catch {
      // The nightly job puts tiers right; never stop a till uploading its sales.
    }
  }

  /** The highest receipt number the cloud has from this till, so a till restored from a backup never reuses one. */
  async lastReceiptSeq(terminal: TerminalEntity): Promise<number> {
    const [row] = (await this.dataSource.query(
      `SELECT coalesce(max(((regexp_match("receiptNo", '-([0-9]+)$'))[1])::bigint), 0) AS seq
         FROM sales_order WHERE "tenantId" = $1 AND "terminalId" = $2`,
      [terminal.tenantId, terminal.id],
    )) as { seq: string }[];
    return Number(row?.seq ?? 0);
  }

  /** Orders that reached the cloud for one branch and trading day (dashboard). */
  async listForBranch(ctx: TenantContext, branchId: string, businessDate: string) {
    assertBranchAccess(ctx, branchId);
    if (!(await this.branches.existsBy({ id: branchId, tenantId: ctx.tenantId }))) throw new NotFoundException('Branch not found');
    const rows = await this.orders.find({
      where: { tenantId: ctx.tenantId, branchId, businessDate },
      order: { openedAt: 'ASC' },
    });
    return rows.map((o) => ({
      id: o.id,
      posOrderId: o.posOrderId,
      receiptNo: o.receiptNo,
      status: o.status,
      channel: o.channel,
      tableLabel: o.tableLabel,
      customerName: o.customerName,
      totalMinor: o.totalMinor,
      taxMinor: o.taxMinor,
      lineCount: o.snapshot.lines.filter((l) => !l.voidedAt).length,
      openedAt: o.openedAt,
      version: o.version,
      taxCheck: o.taxCheck,
      promoCheck: o.promoCheck,
      promoDiscountMinor: o.snapshot.promotions?.totalDiscountMinor ?? 0,
      updatedAt: o.updatedAt,
    }));
  }

  private async applyWithRetry(terminal: TerminalEntity, pack: CountryTaxPack | null, event: SyncPushEventDto, countryCode: string): Promise<SyncPushResult> {
    try {
      return await this.dataSource.transaction((m) => this.apply(m, terminal, pack, event, countryCode));
    } catch (error) {
      // Two pushes racing to create the same order: the second simply runs again.
      if (isUniqueViolation(error)) return this.dataSource.transaction((m) => this.apply(m, terminal, pack, event, countryCode));
      throw error;
    }
  }

  private async apply(m: EntityManager, terminal: TerminalEntity, pack: CountryTaxPack | null, event: SyncPushEventDto, countryCode: string): Promise<SyncPushResult> {
    const key = event.idempotencyKey;
    const inserted = (await m.query(
      `INSERT INTO sync_event (id, "tenantId", "branchId", "terminalId", "idempotencyKey", type, "aggregateId", payload, "deviceCreatedAt", status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'RECEIVED')
       ON CONFLICT ("tenantId", "idempotencyKey") DO NOTHING
       RETURNING id`,
      [generateShortId(), terminal.tenantId, terminal.branchId, terminal.id, key, event.type, event.aggregateId, JSON.stringify(event.payload), event.createdAt],
    )) as { id: string }[];
    if (inserted.length === 0) return { idempotencyKey: key, status: SyncPushStatus.Duplicate };
    const eventId = inserted[0]!.id;

    const outcome = event.type.startsWith('shift.')
      ? await this.applyShift(m, terminal, event)
      : event.type.startsWith('attendance.')
        ? await this.staffTime.applyFromTill(m, terminal, event.aggregateId, event.payload)
        : await this.applyOrder(m, terminal, pack, event, countryCode);
    await m.update(SyncEventEntity, { id: eventId }, { status: outcome.status, error: outcome.error ?? null });
    return { idempotencyKey: key, ...outcome };
  }

  private async applyOrder(
    m: EntityManager,
    terminal: TerminalEntity,
    pack: CountryTaxPack | null,
    event: SyncPushEventDto,
    countryCode: string,
  ): Promise<Omit<SyncPushResult, 'idempotencyKey'>> {
    const reject = (error: string) => ({ status: SyncPushStatus.Rejected, error });
    if (!event.type.startsWith('order.')) return reject(`Unknown event type ${event.type}`);
    const problem = orderSnapshotProblem(event.payload, event.aggregateId);
    if (problem) return reject(`Order is incomplete or invalid: ${problem}`);
    const order = event.payload as unknown as PosOrder;
    if (!order.receiptNo.startsWith(`${terminal.code}-`)) return reject(`Receipt ${order.receiptNo} was not numbered by till ${terminal.code}`);

    const existing = await m.findOne(SalesOrderEntity, {
      where: { tenantId: terminal.tenantId, posOrderId: order.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (existing && existing.terminalId !== terminal.id) return reject('This order belongs to another till');
    if (existing && existing.version >= order.version) return { status: SyncPushStatus.Stale };

    const check = this.checkTax(pack, order);
    const customerId = await findCustomerForOrder(m, terminal.tenantId, countryCode, order);
    const row = m.create(SalesOrderEntity, {
      ...(existing ? { id: existing.id } : {}),
      tenantId: terminal.tenantId,
      branchId: terminal.branchId,
      terminalId: terminal.id,
      posOrderId: order.id,
      receiptNo: order.receiptNo,
      status: order.status,
      channel: order.channel,
      tableLabel: order.tableLabel,
      customerName: order.customerName,
      customerId,
      netMinor: order.netMinor,
      taxMinor: order.taxMinor,
      totalMinor: order.totalMinor,
      discountMinor: order.discountMinor,
      packVersion: order.packVersion,
      businessDate: order.businessDate,
      openedAt: new Date(order.openedAt),
      version: order.version,
      paidAt: order.paidAt ? new Date(order.paidAt) : null,
      snapshot: order,
      taxCheck: check.taxCheck,
      taxCheckDetail: check.detail,
    });
    await m.save(row);
    await this.promotions.afterOrder(m, row, order);
    // Points: in this transaction, keyed by order, so a repeated push never counts twice.
    await this.loyalty.afterOrder(m, row, order);
    // Vouchers: keyed by order and payment, so a repeated push never spends twice; conflicts are flagged, never refused.
    await this.vouchers.afterOrder(m, row, order);
    await this.taxDocs.recordTillRequest(m, row);
    return { status: SyncPushStatus.Applied };
  }

  private async applyShift(m: EntityManager, terminal: TerminalEntity, event: SyncPushEventDto): Promise<Omit<SyncPushResult, 'idempotencyKey'>> {
    const problem = shiftSnapshotProblem(event.payload, event.aggregateId);
    if (problem) return { status: SyncPushStatus.Rejected, error: `Shift is incomplete or invalid: ${problem}` };
    const shift = event.payload as unknown as PosShift;
    const existing = await m.findOne(TillShiftEntity, {
      where: { tenantId: terminal.tenantId, posShiftId: shift.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (existing && existing.terminalId !== terminal.id) return { status: SyncPushStatus.Rejected, error: 'This shift belongs to another till' };
    if (existing && existing.version >= shift.version) return { status: SyncPushStatus.Stale };
    await m.save(
      m.create(TillShiftEntity, {
        ...(existing ? { id: existing.id } : {}),
        tenantId: terminal.tenantId,
        branchId: terminal.branchId,
        terminalId: terminal.id,
        posShiftId: shift.id,
        status: shift.status,
        businessDate: shift.businessDate,
        openedAt: new Date(shift.openedAt),
        closedAt: shift.closedAt ? new Date(shift.closedAt) : null,
        openingFloatMinor: shift.openingFloatMinor,
        expectedCashMinor: shift.expectedCashMinor,
        countedCashMinor: shift.countedCashMinor,
        varianceMinor: shift.varianceMinor,
        version: shift.version,
        snapshot: shift,
      }),
    );
    return { status: SyncPushStatus.Applied };
  }

  /** Till shifts for one branch and trading day (dashboard). */
  async shiftsForBranch(ctx: TenantContext, branchId: string, businessDate: string) {
    assertBranchAccess(ctx, branchId);
    if (!(await this.branches.existsBy({ id: branchId, tenantId: ctx.tenantId }))) throw new NotFoundException('Branch not found');
    const rows = await this.dataSource.getRepository(TillShiftEntity).find({
      where: { tenantId: ctx.tenantId, branchId, businessDate },
      order: { openedAt: 'ASC' },
    });
    return rows.map((s) => ({
      id: s.id,
      terminalId: s.terminalId,
      status: s.status,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      openingFloatMinor: s.openingFloatMinor,
      expectedCashMinor: s.expectedCashMinor,
      countedCashMinor: s.countedCashMinor,
      varianceMinor: s.varianceMinor,
      totals: s.snapshot.totals,
    }));
  }

  /** Recalculates with the cloud's copy of the same tax pack. */
  private checkTax(pack: CountryTaxPack | null, order: PosOrder): { taxCheck: TaxCheck; detail: SalesOrderEntity['taxCheckDetail'] } {
    if (!pack || pack.version !== order.packVersion) return { taxCheck: TaxCheck.NotChecked, detail: null };
    let r;
    try {
      r = calculateOrder(pack, orderTaxInput(order) as OrderInput);
    } catch {
      // e.g. a tax category this pack does not know: keep the sale, flag it.
      return { taxCheck: TaxCheck.Mismatch, detail: null };
    }
    const same =
      r.netMinor === order.netMinor &&
      r.taxMinor === order.taxMinor &&
      r.totalMinor === order.totalMinor &&
      (r.serviceCharge?.totalMinor ?? 0) === (order.serviceCharge?.totalMinor ?? 0);
    return same
      ? { taxCheck: TaxCheck.Ok, detail: null }
      : { taxCheck: TaxCheck.Mismatch, detail: { netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor } };
  }
}
