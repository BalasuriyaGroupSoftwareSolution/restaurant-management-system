import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource, In, type EntityManager } from 'typeorm';
import {
  FilingStatus,
  InvoiceRequestStatus,
  orderTaxInput,
  type TaxDocumentLine,
  type TaxDocumentParty,
  type TaxDocumentView,
} from '@dineflow/shared-types';
import { calculateOrder, TaxDocumentType, type CountryTaxPack, type DocumentRules, type OrderInput } from '@dineflow/tax-core';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TaxProfileEntity } from '../tenancy/entities/tax-profile.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { TAX_PACKS } from '../catalog/tax/tax-pack.service.js';
import { SalesOrderEntity, TaxCheck } from '../sync/entities/sales-order.entity.js';
import { TaxDocumentEntity } from './entities/tax-document.entity.js';
import { InvoiceRequestEntity } from './entities/invoice-request.entity.js';
import { FilingService } from './filing.service.js';
import { localDate } from './filing.js';

/** A reason a document cannot be issued yet, shown to the manager. Not a crash. */
class IssueProblem extends Error {}

const SYSTEM = 'SYSTEM';

export interface BuyerInput {
  kind: 'TAX_INVOICE' | 'COMMERCIAL_INVOICE';
  buyerTin?: string | null;
  buyerName: string;
  buyerAddress: string;
}

/**
 * Issues tax documents in the cloud (Stage 10). The till only ever prints
 * receipts; when a customer wants a VAT tax invoice, the till records the
 * request with the order, and this service issues the invoice once the paid
 * order reaches the cloud, online in seconds or after the till reconnects.
 *
 * Every document gets its number from the branch's central counter, inside
 * the transaction that saves it, and is sent to the tax authority straight
 * after (FilingService).
 */
@Injectable()
export class TaxDocumentService {
  private readonly log = new Logger(TaxDocumentService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly filing: FilingService,
  ) {}

  // ---------- from the till ----------

  /** Saves a till's invoice request. Runs inside the push transaction that saves the order, so the request cannot be lost. */
  async recordTillRequest(m: EntityManager, order: SalesOrderEntity): Promise<void> {
    const r = order.snapshot.invoiceRequest;
    if (!r) return;
    await m
      .createQueryBuilder()
      .insert()
      .into(InvoiceRequestEntity)
      .values({
        id: generateShortId(),
        tenantId: order.tenantId,
        branchId: order.branchId,
        salesOrderId: order.id,
        receiptNo: order.receiptNo,
        source: 'TILL',
        kind: r.kind,
        buyerTin: r.buyerTin,
        buyerName: r.buyerName,
        buyerAddress: r.buyerAddress,
        requestedBy: r.requestedBy,
        requestedAt: new Date(r.requestedAt),
        status: InvoiceRequestStatus.Waiting,
        problem: null,
        documentId: null,
      })
      .orIgnore()
      .execute();
  }

  /** After a till's order reached the cloud: issue what it asked for, or the credit note a refund needs. Never throws. */
  async afterOrderSynced(tenantId: string, posOrderId: string): Promise<void> {
    try {
      const order = await this.dataSource.getRepository(SalesOrderEntity).findOneBy({ tenantId, posOrderId });
      if (order) await this.processOrder(tenantId, order.id);
    } catch (error) {
      this.log.warn(`Could not issue documents for order ${posOrderId}: ${(error as Error).message}`);
    }
  }

  /** Documents for one of the till's orders, so it can print the tax invoice. */
  async forTill(terminal: TerminalEntity, posOrderId: string) {
    const order = await this.dataSource.getRepository(SalesOrderEntity).findOneBy({ tenantId: terminal.tenantId, posOrderId, branchId: terminal.branchId });
    if (!order) return { request: null, documents: [] };
    const request = await this.dataSource.getRepository(InvoiceRequestEntity).findOne({
      where: { tenantId: terminal.tenantId, salesOrderId: order.id },
      order: { createdAt: 'DESC' },
    });
    const docs = await this.dataSource.getRepository(TaxDocumentEntity).find({ where: { tenantId: terminal.tenantId, salesOrderId: order.id }, order: { issuedAt: 'ASC' } });
    return { request: request ? { status: request.status, problem: request.problem } : null, documents: await this.views(docs) };
  }

  // ---------- issuing ----------

  /**
   * Issues whatever an order is waiting for. Locks the order row, so two
   * pushes or a push and the retry job never issue twice.
   */
  async processOrder(tenantId: string, salesOrderId: string, by = SYSTEM): Promise<TaxDocumentEntity[]> {
    const issued = await this.dataSource.transaction(async (m) => {
      const order = await m.findOne(SalesOrderEntity, { where: { tenantId, id: salesOrderId }, lock: { mode: 'pessimistic_write' } });
      if (!order) return [];
      const docs: TaxDocumentEntity[] = [];
      const open = await m.find(InvoiceRequestEntity, {
        where: { tenantId, salesOrderId, status: In([InvoiceRequestStatus.Waiting, InvoiceRequestStatus.Blocked]) },
        order: { createdAt: 'ASC' },
      });
      for (const request of open) {
        if (order.status === 'VOIDED' || order.status === 'REFUNDED') {
          await m.update(InvoiceRequestEntity, { id: request.id }, { status: InvoiceRequestStatus.Cancelled, problem: `The sale was ${order.status.toLowerCase()} before an invoice was issued` });
        } else if (order.status === 'PAID') {
          const doc = await this.issueForRequest(m, order, request, by);
          if (doc) docs.push(doc);
        }
      }
      if (order.status === 'REFUNDED') {
        for (const invoice of await this.uncreditedInvoices(m, order)) {
          const reason = `Refunded on the till${order.snapshot.voidReason ? `: ${order.snapshot.voidReason}` : ''}`;
          docs.push(await this.issueCreditNote(m, invoice, reason, by));
        }
      }
      return docs;
    });
    for (const d of issued) if (d.type !== TaxDocumentType.CommercialInvoice) await this.filing.sendNow(d.id);
    return issued;
  }

  /** Every 5 minutes: requests that could not be issued because of a passing error (not a blocked one). */
  @Interval('invoice-requests', 300_000)
  async retryWaiting(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const rows = (await this.dataSource.query(
        `SELECT DISTINCT o."tenantId", o.id FROM sales_order o
           JOIN invoice_request r ON r."salesOrderId" = o.id AND r.status = 'WAITING'
          WHERE o.status IN ('PAID', 'VOIDED', 'REFUNDED')
         UNION
         SELECT DISTINCT o."tenantId", o.id FROM sales_order o
           JOIN tax_document i ON i."salesOrderId" = o.id AND i.type = 'TAX_INVOICE'
          WHERE o.status = 'REFUNDED'
            AND NOT EXISTS (SELECT 1 FROM tax_document c WHERE c."relatesToId" = i.id AND c.type = 'CREDIT_NOTE')
         LIMIT 200`,
      )) as { tenantId: string; id: string }[];
      for (const r of rows) {
        try {
          await this.processOrder(r.tenantId, r.id);
        } catch (error) {
          this.log.warn(`Retry for order ${r.id} failed: ${(error as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async issueForRequest(m: EntityManager, order: SalesOrderEntity, request: InvoiceRequestEntity, by: string): Promise<TaxDocumentEntity | null> {
    try {
      const live = await this.liveDocuments(m, order);
      if (live.length) throw new IssueProblem(`This sale already has ${live.map((d) => d.documentNumber).join(', ')}. Issue a credit note first to replace it.`);
      const doc = await this.issueInvoice(m, order, request, by);
      await m.update(InvoiceRequestEntity, { id: request.id }, { status: InvoiceRequestStatus.Issued, problem: null, documentId: doc.id });
      return doc;
    } catch (error) {
      if (!(error instanceof IssueProblem)) throw error;
      await m.update(InvoiceRequestEntity, { id: request.id }, { status: InvoiceRequestStatus.Blocked, problem: error.message.slice(0, 400) });
      return null;
    }
  }

  private async issueInvoice(m: EntityManager, order: SalesOrderEntity, request: InvoiceRequestEntity, by: string): Promise<TaxDocumentEntity> {
    const { tenant, branch, profile, pack, rules } = await this.setting(m, order.tenantId, order.branchId);
    const type = request.kind === 'TAX_INVOICE' ? TaxDocumentType.TaxInvoice : TaxDocumentType.CommercialInvoice;
    const buyer: TaxDocumentParty = { tin: request.buyerTin, name: request.buyerName, address: request.buyerAddress };
    if (type === TaxDocumentType.TaxInvoice) {
      if (!profile.vatRegistered || !profile.tin) {
        throw new IssueProblem(`${profile.legalName} is not set up as VAT-registered with a TIN (Tax profiles). A VAT tax invoice cannot be issued.`);
      }
      const tinProblem = request.buyerTin ? rules.tinProblem(request.buyerTin) : 'The buyer has no TIN';
      if (tinProblem) throw new IssueProblem(`${tinProblem}. Correct the request or issue a commercial invoice.`);
    }
    if (order.taxCheck !== TaxCheck.Ok) {
      throw new IssueProblem(
        order.taxCheck === TaxCheck.Mismatch
          ? "The till's tax totals differ from the cloud's. A manager must check the sale before an invoice is issued."
          : `The till used tax rules ${order.packVersion}, which the cloud does not run, so the totals cannot be confirmed.`,
      );
    }
    const all = this.lines(pack, order);
    const taxable = type === TaxDocumentType.TaxInvoice ? all.filter((l) => rules.invoiceCategories.includes(l.taxCategory as never)) : all;
    const other = type === TaxDocumentType.TaxInvoice ? all.filter((l) => !taxable.includes(l)) : [];
    if (!taxable.length) throw new IssueProblem('Nothing in this sale is subject to VAT. Issue a commercial invoice instead.');
    const tz = branch.timeZone ?? tenant.timeZone;
    return this.save(m, {
      type,
      tenant,
      branch,
      rules,
      order,
      supplier: { tin: profile.tin, name: profile.legalName, address: profile.registeredAddress },
      buyer,
      lines: taxable,
      otherLines: other,
      supplyDate: order.paidAt ? localDate(order.paidAt, tz) : order.businessDate,
      packVersion: pack.version,
      relatesTo: null,
      reason: null,
      by,
    });
  }

  /** A credit note cancelling a whole tax invoice. Same amounts and parties as the invoice. */
  private async issueCreditNote(m: EntityManager, invoice: TaxDocumentEntity, reason: string, by: string): Promise<TaxDocumentEntity> {
    const { tenant, branch, rules } = await this.setting(m, invoice.tenantId, invoice.branchId);
    const order = await m.findOneByOrFail(SalesOrderEntity, { id: invoice.salesOrderId });
    const note = await this.save(m, {
      type: TaxDocumentType.CreditNote,
      tenant,
      branch,
      rules,
      order,
      supplier: invoice.supplier,
      buyer: invoice.buyer,
      lines: invoice.lines,
      otherLines: invoice.otherLines,
      supplyDate: invoice.supplyDate,
      packVersion: invoice.packVersion,
      relatesTo: invoice,
      reason: reason.slice(0, 300),
      by,
      breakdown: invoice.breakdown,
    });
    await this.filing.closeRejection(m, invoice.tenantId, invoice.id);
    return note;
  }

  private async save(
    m: EntityManager,
    p: {
      type: TaxDocumentType;
      tenant: TenantEntity;
      branch: BranchEntity;
      rules: DocumentRules;
      order: SalesOrderEntity;
      supplier: TaxDocumentParty;
      buyer: TaxDocumentParty;
      lines: TaxDocumentLine[];
      otherLines: TaxDocumentLine[];
      supplyDate: string;
      packVersion: string;
      relatesTo: TaxDocumentEntity | null;
      reason: string | null;
      by: string;
      breakdown?: TaxDocumentEntity['breakdown'];
    },
  ): Promise<TaxDocumentEntity> {
    const issuedAt = new Date();
    const issueDate = localDate(issuedAt, p.branch.timeZone ?? p.tenant.timeZone);
    let seriesCode: string;
    try {
      seriesCode = p.rules.seriesCode(p.type, p.branch.invoiceSeriesCode);
    } catch (error) {
      throw new IssueProblem((error as Error).message);
    }
    const seq = await this.nextNumber(m, p.order.tenantId, p.branch.id, p.type, seriesCode);
    const documentNumber = p.rules.formatNumber(p.type, { seriesCode, seq, issueDate });
    const sum = (k: 'netMinor' | 'taxMinor' | 'totalMinor') => p.lines.reduce((s, l) => s + l[k], 0);
    const doc = m.create(TaxDocumentEntity, {
      id: generateShortId(),
      tenantId: p.order.tenantId,
      branchId: p.branch.id,
      type: p.type,
      documentNumber,
      seriesCode,
      seq,
      salesOrderId: p.order.id,
      receiptNo: p.order.receiptNo,
      relatesToId: p.relatesTo?.id ?? null,
      relatesToNumber: p.relatesTo?.documentNumber ?? null,
      reason: p.reason,
      issueDate,
      supplyDate: p.supplyDate,
      issuedAt,
      issuedBy: p.by,
      supplier: p.supplier,
      buyer: p.buyer,
      lines: p.lines,
      otherLines: p.otherLines,
      breakdown: p.breakdown ?? breakdownOf(p.lines),
      netMinor: sum('netMinor'),
      taxMinor: sum('taxMinor'),
      totalMinor: sum('totalMinor'),
      currencyCode: p.tenant.currencyCode,
      packVersion: p.packVersion,
    });
    try {
      await m.insert(TaxDocumentEntity, doc);
    } catch (error) {
      if (isUniqueViolation(error) && p.type === TaxDocumentType.CreditNote) throw new ConflictException('This invoice already has a credit note');
      throw error;
    }
    if (p.type !== TaxDocumentType.CommercialInvoice) await this.filing.enqueue(m, doc);
    return doc;
  }

  /**
   * Takes the next number in a series. The UPDATE locks the counter row until
   * the transaction ends, so numbers are unique and, because a failed save
   * rolls the counter back too, continuous.
   */
  private async nextNumber(m: EntityManager, tenantId: string, branchId: string, type: string, seriesCode: string): Promise<number> {
    await m.query(
      `INSERT INTO document_counter (id, "tenantId", "branchId", type, "seriesCode", "lastSeq")
       VALUES ($1, $2, $3, $4, $5, 0)
       ON CONFLICT ("tenantId", type, "seriesCode") DO NOTHING`,
      [generateShortId(), tenantId, branchId, type, seriesCode],
    );
    const result = (await m.query(
      `UPDATE document_counter SET "lastSeq" = "lastSeq" + 1, "updatedAt" = now()
        WHERE "tenantId" = $1 AND type = $2 AND "seriesCode" = $3 RETURNING "lastSeq"`,
      [tenantId, type, seriesCode],
    )) as unknown[];
    // The PostgreSQL driver returns [rows, affected] for UPDATE ... RETURNING.
    const rows = (Array.isArray(result[0]) ? result[0] : result) as { lastSeq: number }[];
    return Number(rows[0]!.lastSeq);
  }

  private async setting(m: EntityManager, tenantId: string, branchId: string) {
    const tenant = await m.findOneByOrFail(TenantEntity, { id: tenantId });
    const branch = await m.findOneByOrFail(BranchEntity, { id: branchId, tenantId });
    const profile = await m.findOneByOrFail(TaxProfileEntity, { id: branch.taxProfileId, tenantId });
    const pack = TAX_PACKS.get(tenant.countryCode);
    if (!pack?.documents) throw new IssueProblem(`DineFlow has no document rules for ${tenant.countryCode} yet`);
    return { tenant, branch, profile, pack, rules: pack.documents };
  }

  /** The sale's lines as the cloud calculates them (same pack as the till; the tax check confirmed they agree). */
  private lines(pack: CountryTaxPack, order: SalesOrderEntity): TaxDocumentLine[] {
    const calc = calculateOrder(pack, orderTaxInput(order.snapshot) as OrderInput);
    const byId = new Map(order.snapshot.lines.map((l) => [l.id, l]));
    const items = calc.lines.map((r) => {
      const l = byId.get(r.id)!;
      return {
        description: [l.name, l.variantName, ...l.modifiers.map((x) => `+ ${x.name}`)].filter(Boolean).join(', '),
        quantity: l.quantity,
        unitCode: l.unitCode,
        netMinor: r.netMinor,
        taxMinor: r.taxMinor,
        totalMinor: r.totalMinor,
        rateBasisPoints: r.rateBasisPoints,
        taxCategory: r.taxCategory,
      };
    });
    // The service charge has its own line (one per tax rate), so the document adds up to the bill.
    const charge = (calc.serviceCharge?.parts ?? []).map((p) => ({
      description: `Service charge ${calc.serviceCharge!.basisPoints / 100}%`,
      quantity: 1,
      unitCode: 'EACH',
      netMinor: p.netMinor,
      taxMinor: p.taxMinor,
      totalMinor: p.totalMinor,
      rateBasisPoints: p.rateBasisPoints,
      taxCategory: p.taxCategory,
    }));
    return [...items, ...charge];
  }

  /** Invoices of the sale that no credit note cancels. */
  private async liveDocuments(m: EntityManager, order: SalesOrderEntity): Promise<TaxDocumentEntity[]> {
    const docs = await m.find(TaxDocumentEntity, { where: { tenantId: order.tenantId, salesOrderId: order.id } });
    const credited = new Set(docs.filter((d) => d.type === TaxDocumentType.CreditNote).map((d) => d.relatesToId));
    return docs.filter((d) => (d.type === TaxDocumentType.TaxInvoice || d.type === TaxDocumentType.CommercialInvoice) && !credited.has(d.id));
  }

  private async uncreditedInvoices(m: EntityManager, order: SalesOrderEntity): Promise<TaxDocumentEntity[]> {
    return (await this.liveDocuments(m, order)).filter((d) => d.type === TaxDocumentType.TaxInvoice);
  }

  // ---------- dashboard ----------

  async list(ctx: TenantContext, branchId: string, from: string, to: string) {
    assertBranchAccess(ctx, branchId);
    const docs = await this.dataSource
      .getRepository(TaxDocumentEntity)
      .createQueryBuilder('d')
      .where('d."tenantId" = :t AND d."branchId" = :b AND d."issueDate" BETWEEN :from AND :to', { t: ctx.tenantId, b: branchId, from, to })
      .orderBy('d."issuedAt"', 'DESC')
      .take(500)
      .getMany();
    const filing = await this.filing.statusOf(docs.map((d) => d.id));
    return docs.map((d) => ({
      id: d.id,
      type: d.type,
      documentNumber: d.documentNumber,
      issueDate: d.issueDate,
      receiptNo: d.receiptNo,
      buyerName: d.buyer.name,
      buyerTin: d.buyer.tin,
      totalMinor: d.totalMinor,
      taxMinor: d.taxMinor,
      relatesToNumber: d.relatesToNumber,
      filingStatus: filing.get(d.id)?.status ?? FilingStatus.NotRequired,
      filingError: filing.get(d.id)?.lastError ?? null,
    }));
  }

  async view(ctx: TenantContext, id: string): Promise<TaxDocumentView & { filing: unknown }> {
    const doc = await this.dataSource.getRepository(TaxDocumentEntity).findOneBy({ tenantId: ctx.tenantId, id });
    if (!doc) throw new NotFoundException('Document not found');
    assertBranchAccess(ctx, doc.branchId);
    const [v] = await this.views([doc]);
    const t = (await this.filing.statusOf([doc.id])).get(doc.id);
    return { ...v!, filing: t ? { status: t.status, attempts: t.attempts, lastError: t.lastError, reference: t.reference, completedAt: t.completedAt } : null };
  }

  /** Requests not issued yet, with their age against the country's issue limit. */
  async openRequests(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const rules = TAX_PACKS.get(tenant.countryCode)?.documents;
    const rows = (await this.dataSource.query(
      `SELECT r.id, r."receiptNo", r.kind, r.source, r."buyerName", r."buyerTin", r.status, r.problem, r."requestedAt",
              o.status AS "orderStatus", o."totalMinor", coalesce(o."paidAt", r."requestedAt") AS "supplyAt"
         FROM invoice_request r JOIN sales_order o ON o.id = r."salesOrderId"
        WHERE r."tenantId" = $1 AND r."branchId" = $2 AND r.status IN ('WAITING', 'BLOCKED')
        ORDER BY r."requestedAt"`,
      [ctx.tenantId, branchId],
    )) as { supplyAt: Date; totalMinor: string }[];
    const now = Date.now();
    return rows.map((r) => {
      const ageDays = Math.floor((now - new Date(r.supplyAt).getTime()) / 86_400_000);
      const level = !rules
        ? 'OK'
        : ageDays >= rules.issueLimitDays
          ? 'OVERDUE'
          : ageDays >= rules.requestEscalateDays
            ? 'ESCALATE'
            : ageDays >= rules.requestWarnDays
              ? 'WARN'
              : 'OK';
      return { ...r, totalMinor: Number(r.totalMinor), ageDays, level, issueLimitDays: rules?.issueLimitDays ?? null };
    });
  }

  /** Tries a waiting or blocked request again (e.g. after fixing the tax profile). */
  async retryRequest(ctx: TenantContext, requestId: string) {
    const r = await this.dataSource.getRepository(InvoiceRequestEntity).findOneBy({ tenantId: ctx.tenantId, id: requestId });
    if (!r) throw new NotFoundException('Request not found');
    assertBranchAccess(ctx, r.branchId);
    await this.processOrder(ctx.tenantId, r.salesOrderId, ctx.userId);
    return this.dataSource.getRepository(InvoiceRequestEntity).findOneByOrFail({ id: r.id });
  }

  /** A customer comes back (within the legal limit) and asks for an invoice for a paid sale. */
  async requestFromDashboard(ctx: TenantContext, branchId: string, posOrderId: string, input: BuyerInput) {
    assertBranchAccess(ctx, branchId);
    const order = await this.dataSource.getRepository(SalesOrderEntity).findOneBy({ tenantId: ctx.tenantId, branchId, posOrderId });
    if (!order) throw new NotFoundException('Sale not found');
    if (order.status !== 'PAID') throw new BadRequestException('Only a paid sale can have an invoice');
    await this.dataSource.transaction(async (m) => {
      await m.findOne(SalesOrderEntity, { where: { id: order.id }, lock: { mode: 'pessimistic_write' } });
      const open = await m.count(InvoiceRequestEntity, {
        where: { tenantId: ctx.tenantId, salesOrderId: order.id, status: In([InvoiceRequestStatus.Waiting, InvoiceRequestStatus.Blocked]) },
      });
      if (open) throw new ConflictException('This sale already has a request waiting');
      const live = await this.liveDocuments(m, order);
      if (live.length) throw new ConflictException(`This sale already has ${live.map((d) => d.documentNumber).join(', ')}. Issue a credit note first.`);
      await m.insert(InvoiceRequestEntity, {
        id: generateShortId(),
        tenantId: ctx.tenantId,
        branchId,
        salesOrderId: order.id,
        receiptNo: order.receiptNo,
        source: 'DASHBOARD',
        kind: input.kind,
        buyerTin: input.buyerTin?.trim() || null,
        buyerName: input.buyerName.trim(),
        buyerAddress: input.buyerAddress.trim(),
        requestedBy: ctx.userId,
        requestedAt: new Date(),
        status: InvoiceRequestStatus.Waiting,
        problem: null,
        documentId: null,
      });
    });
    const docs = await this.processOrder(ctx.tenantId, order.id, ctx.userId);
    const request = await this.dataSource.getRepository(InvoiceRequestEntity).findOne({ where: { tenantId: ctx.tenantId, salesOrderId: order.id }, order: { createdAt: 'DESC' } });
    return { request: { id: request!.id, status: request!.status, problem: request!.problem }, documents: await this.views(docs) };
  }

  /** Cancels a whole tax invoice with a credit note. */
  async creditNote(ctx: TenantContext, invoiceId: string, reason: string): Promise<TaxDocumentView> {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Give a reason for the credit note');
    const note = await this.dataSource.transaction(async (m) => {
      const invoice = await m.findOneBy(TaxDocumentEntity, { tenantId: ctx.tenantId, id: invoiceId });
      if (!invoice) throw new NotFoundException('Document not found');
      assertBranchAccess(ctx, invoice.branchId);
      if (invoice.type !== TaxDocumentType.TaxInvoice) throw new BadRequestException('Only a tax invoice can have a credit note');
      await m.findOne(SalesOrderEntity, { where: { id: invoice.salesOrderId }, lock: { mode: 'pessimistic_write' } });
      try {
        return await this.issueCreditNote(m, invoice, why, ctx.userId);
      } catch (error) {
        if (error instanceof IssueProblem) throw new BadRequestException(error.message);
        throw error;
      }
    });
    await this.filing.sendNow(note.id);
    const [v] = await this.views([note]);
    return v!;
  }

  async views(docs: TaxDocumentEntity[]): Promise<TaxDocumentView[]> {
    const filing = await this.filing.statusOf(docs.map((d) => d.id));
    const tenants = new Map<string, TenantEntity>();
    const out: TaxDocumentView[] = [];
    for (const d of docs) {
      if (!tenants.has(d.tenantId)) tenants.set(d.tenantId, await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: d.tenantId }));
      const rules = TAX_PACKS.get(tenants.get(d.tenantId)!.countryCode)?.documents;
      out.push({
        id: d.id,
        type: d.type,
        documentNumber: d.documentNumber,
        title: rules?.titles[d.type] ?? d.type,
        notices: [...(rules?.notices[d.type] ?? [])],
        issueDate: rules ? rules.formatDate(d.issueDate) : d.issueDate,
        supplyDate: rules ? rules.formatDate(d.supplyDate) : d.supplyDate,
        issuedAt: d.issuedAt.toISOString(),
        supplier: d.supplier,
        buyer: d.buyer,
        lines: d.lines,
        otherLines: d.otherLines,
        breakdown: d.breakdown,
        netMinor: d.netMinor,
        taxMinor: d.taxMinor,
        totalMinor: d.totalMinor,
        currencyCode: d.currencyCode,
        receiptNo: d.receiptNo,
        relatesToNumber: d.relatesToNumber,
        reason: d.reason,
        filingStatus: filing.get(d.id)?.status ?? FilingStatus.NotRequired,
        packVersion: d.packVersion,
      });
    }
    return out;
  }
}

/** Totals per rate, from the document's lines. */
function breakdownOf(lines: TaxDocumentLine[]): TaxDocumentEntity['breakdown'] {
  const by = new Map<string, { rateBasisPoints: number | null; netMinor: number; taxMinor: number }>();
  for (const l of lines) {
    const k = String(l.rateBasisPoints);
    const b = by.get(k) ?? { rateBasisPoints: l.rateBasisPoints, netMinor: 0, taxMinor: 0 };
    b.netMinor += l.netMinor;
    b.taxMinor += l.taxMinor;
    by.set(k, b);
  }
  return [...by.values()];
}
