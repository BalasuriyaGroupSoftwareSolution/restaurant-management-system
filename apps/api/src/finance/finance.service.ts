import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { AuditService } from '../audit/audit.service.js';
import { StockInsightService } from '../stock-insight/stock-insight.service.js';
import { ExpenseCategoryEntity, ExpenseEntity, PaymentSettlementEntity } from './finance.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;
/** Categories a new restaurant starts with; the owner can add and archive. */
export const DEFAULT_EXPENSE_CATEGORIES = ['Rent', 'Electricity and water', 'Gas', 'Repairs', 'Cleaning', 'Transport', 'Salaries and wages', 'Marketing', 'Bank and card fees', 'Other'];

export interface ExpenseInput {
  kind?: 'EXPENSE' | 'TOP_UP';
  categoryId?: string | null;
  date: string;
  amountMinor: number;
  method: 'PETTY_CASH' | 'BANK' | 'CARD';
  payee?: string | null;
  note?: string | null;
}
export interface SettlementInput {
  salesDate: string;
  receivedOn: string;
  provider: string;
  amountMinor: number;
  feeMinor?: number;
  reference?: string | null;
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Phase 5, cash and finance: expenses and petty cash, card settlements
 * against card sales, a daily finance view and a simple profit and loss.
 * Management figures, not accounts or a tax return.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly stock: StockInsightService,
  ) {}

  private period(from: string, to: string) {
    if (!DATE.test(from ?? '') || !DATE.test(to ?? '') || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at a time`);
  }

  private async branch(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    if (!(await this.dataSource.getRepository(BranchEntity).existsBy({ tenantId: ctx.tenantId, id: branchId }))) throw new NotFoundException('Branch not found');
  }

  private async branchIds(ctx: TenantContext, branchId?: string): Promise<string[]> {
    if (branchId) {
      await this.branch(ctx, branchId);
      return [branchId];
    }
    if (ctx.branchId) return [ctx.branchId];
    return (await this.dataSource.getRepository(BranchEntity).findBy({ tenantId: ctx.tenantId })).map((b) => b.id);
  }

  // ---------- categories ----------

  async categories(ctx: TenantContext) {
    const repo = this.dataSource.getRepository(ExpenseCategoryEntity);
    let rows = await repo.find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } });
    if (rows.length === 0) {
      await repo.createQueryBuilder().insert().values(DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ id: generateShortId(), tenantId: ctx.tenantId, name }))).orIgnore().execute();
      rows = await repo.find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } });
    }
    return rows.map((c) => ({ id: c.id, name: c.name, archived: !!c.archivedAt }));
  }

  async saveCategory(ctx: TenantContext, id: string | null, input: { name: string; archived?: boolean }) {
    const name = input.name?.trim();
    if (!name) throw new BadRequestException('Name the category');
    const repo = this.dataSource.getRepository(ExpenseCategoryEntity);
    const clash = await repo.findOne({ where: { tenantId: ctx.tenantId, name } });
    if (clash && clash.id !== id) throw new ConflictException('A category with that name exists');
    const row = id ? await repo.findOne({ where: { tenantId: ctx.tenantId, id } }) : repo.create({ tenantId: ctx.tenantId });
    if (!row) throw new NotFoundException('Category not found');
    row.name = name.slice(0, 60);
    row.archivedAt = input.archived ? (row.archivedAt ?? new Date()) : null;
    const saved = await repo.save(row);
    return { id: saved.id };
  }

  // ---------- expenses and petty cash ----------

  async expenses(ctx: TenantContext, branchId: string, from: string, to: string) {
    this.period(from, to);
    await this.branch(ctx, branchId);
    const repo = this.dataSource.getRepository(ExpenseEntity);
    const rows = await repo.find({ where: { tenantId: ctx.tenantId, branchId, date: Between(from, to) }, order: { date: 'DESC', createdAt: 'DESC' } });
    const cats = new Map((await this.categories(ctx)).map((c) => [c.id, c.name]));
    const live = rows.filter((r) => !r.voidedAt);
    const byCategory = new Map<string, number>();
    for (const r of live.filter((x) => x.kind === 'EXPENSE')) byCategory.set(cats.get(r.categoryId!) ?? '?', (byCategory.get(cats.get(r.categoryId!) ?? '?') ?? 0) + r.amountMinor);
    return {
      from,
      to,
      pettyCashMinor: await this.pettyCash(ctx.tenantId, branchId),
      totalMinor: live.filter((x) => x.kind === 'EXPENSE').reduce((s, r) => s + r.amountMinor, 0),
      byCategory: [...byCategory.entries()].map(([name, amountMinor]) => ({ name, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor),
      rows: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        date: r.date,
        category: r.categoryId ? (cats.get(r.categoryId) ?? '?') : null,
        categoryId: r.categoryId,
        amountMinor: r.amountMinor,
        method: r.method,
        payee: r.payee,
        note: r.note,
        voided: !!r.voidedAt,
        voidReason: r.voidReason,
      })),
    };
  }

  /** Petty cash in the box now: every top-up less everything paid from it. */
  private async pettyCash(tenantId: string, branchId: string): Promise<number> {
    const [row] = (await this.dataSource.query(
      `SELECT coalesce(sum(CASE WHEN kind = 'TOP_UP' THEN "amountMinor" WHEN method = 'PETTY_CASH' THEN -"amountMinor" ELSE 0 END), 0) AS bal
         FROM expense WHERE "tenantId" = $1 AND "branchId" = $2 AND "voidedAt" IS NULL`,
      [tenantId, branchId],
    )) as { bal: string }[];
    return Number(row?.bal ?? 0);
  }

  async addExpense(ctx: TenantContext, branchId: string, input: ExpenseInput) {
    const kind = input.kind ?? 'EXPENSE';
    if (!DATE.test(input.date ?? '')) throw new BadRequestException('Date as YYYY-MM-DD');
    if (input.date > addDays(new Date().toISOString().slice(0, 10), 1)) throw new BadRequestException('The date cannot be in the future');
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw new BadRequestException('Amount must be more than zero');
    if (kind === 'TOP_UP' && input.method === 'PETTY_CASH') throw new BadRequestException('A top-up comes from the bank or a card, into petty cash');
    return this.dataSource.transaction(async (m) => {
      await this.branch(ctx, branchId);
      let categoryId: string | null = null;
      if (kind === 'EXPENSE') {
        const cat = input.categoryId ? await m.findOne(ExpenseCategoryEntity, { where: { tenantId: ctx.tenantId, id: input.categoryId } }) : null;
        if (!cat || cat.archivedAt) throw new BadRequestException('Choose a category');
        categoryId = cat.id;
      }
      if (kind === 'EXPENSE' && input.method === 'PETTY_CASH') {
        // Lock the branch's petty cash so two people cannot spend the same note.
        await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`petty:${ctx.tenantId}:${branchId}`]);
        const balance = await this.pettyCash(ctx.tenantId, branchId);
        if (input.amountMinor > balance) throw new ConflictException('There is not that much in petty cash. Add a top-up first.');
      }
      const e = await m.save(
        m.create(ExpenseEntity, {
          tenantId: ctx.tenantId,
          branchId,
          kind,
          categoryId,
          date: input.date,
          amountMinor: input.amountMinor,
          method: input.method,
          payee: input.payee?.trim().slice(0, 100) || null,
          note: input.note?.trim().slice(0, 300) || null,
          createdBy: ctx.userId,
          voidedAt: null,
          voidReason: null,
        }),
      );
      await this.audit.record(ctx, { action: kind === 'TOP_UP' ? 'finance.petty_top_up' : 'finance.expense', entityType: 'expense', entityId: e.id, detail: { branchId, amountMinor: e.amountMinor, method: e.method, categoryId } }, m);
      return { id: e.id };
    });
  }

  async voidExpense(ctx: TenantContext, id: string, reason: string) {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Say why');
    await this.dataSource.transaction(async (m) => {
      const e = await m.findOne(ExpenseEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Not found');
      assertBranchAccess(ctx, e.branchId);
      if (e.voidedAt) return;
      if (e.kind === 'TOP_UP') {
        await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`petty:${ctx.tenantId}:${e.branchId}`]);
        if ((await this.pettyCash(ctx.tenantId, e.branchId)) < e.amountMinor) throw new ConflictException('That money has been spent from petty cash already');
      }
      await m.update(ExpenseEntity, { id: e.id, tenantId: ctx.tenantId }, { voidedAt: new Date(), voidReason: why.slice(0, 300) });
      await this.audit.record(ctx, { action: 'finance.expense_void', entityType: 'expense', entityId: e.id, detail: { amountMinor: e.amountMinor, reason: why } }, m);
    });
  }

  // ---------- card settlements ----------

  /** Card sales per trading day against what the card company paid in. */
  async settlements(ctx: TenantContext, branchId: string, from: string, to: string) {
    this.period(from, to);
    await this.branch(ctx, branchId);
    const card = await this.cardSalesByDay(ctx.tenantId, [branchId], from, to);
    const rows = await this.dataSource.getRepository(PaymentSettlementEntity).find({ where: { tenantId: ctx.tenantId, branchId, salesDate: Between(from, to) }, order: { salesDate: 'ASC', createdAt: 'ASC' } });
    const paid = new Map<string, { amountMinor: number; feeMinor: number }>();
    for (const r of rows.filter((x) => !x.voidedAt)) {
      const p = paid.get(r.salesDate) ?? { amountMinor: 0, feeMinor: 0 };
      p.amountMinor += r.amountMinor;
      p.feeMinor += r.feeMinor;
      paid.set(r.salesDate, p);
    }
    const days = [...new Set([...card.keys(), ...paid.keys()])].sort();
    const byDay = days.map((date) => {
      const cardSalesMinor = card.get(date) ?? 0;
      const p = paid.get(date) ?? { amountMinor: 0, feeMinor: 0 };
      // What is still missing once the fee is allowed for.
      const differenceMinor = cardSalesMinor - p.amountMinor - p.feeMinor;
      return { date, cardSalesMinor, settledMinor: p.amountMinor, feeMinor: p.feeMinor, differenceMinor, status: !paid.has(date) ? 'WAITING' : differenceMinor === 0 ? 'MATCHED' : 'DIFFERENT' };
    });
    return {
      from,
      to,
      byDay,
      totals: byDay.reduce((s, d) => ({ cardSalesMinor: s.cardSalesMinor + d.cardSalesMinor, settledMinor: s.settledMinor + d.settledMinor, feeMinor: s.feeMinor + d.feeMinor, differenceMinor: s.differenceMinor + d.differenceMinor }), { cardSalesMinor: 0, settledMinor: 0, feeMinor: 0, differenceMinor: 0 }),
      settlements: rows.map((r) => ({ id: r.id, salesDate: r.salesDate, receivedOn: r.receivedOn, provider: r.provider, amountMinor: r.amountMinor, feeMinor: r.feeMinor, reference: r.reference, voided: !!r.voidedAt })),
    };
  }

  async addSettlement(ctx: TenantContext, branchId: string, input: SettlementInput) {
    if (!DATE.test(input.salesDate ?? '') || !DATE.test(input.receivedOn ?? '') || input.receivedOn < input.salesDate) throw new BadRequestException('Dates as YYYY-MM-DD; received on or after the sales day');
    if (!Number.isInteger(input.amountMinor) || input.amountMinor < 0 || !Number.isInteger(input.feeMinor ?? 0) || (input.feeMinor ?? 0) < 0) throw new BadRequestException('Amounts must be zero or more');
    const provider = input.provider?.trim();
    if (!provider) throw new BadRequestException('Name the card company or bank');
    return this.dataSource.transaction(async (m) => {
      await this.branch(ctx, branchId);
      const s = await m.save(m.create(PaymentSettlementEntity, { tenantId: ctx.tenantId, branchId, salesDate: input.salesDate, receivedOn: input.receivedOn, provider: provider.slice(0, 60), amountMinor: input.amountMinor, feeMinor: input.feeMinor ?? 0, reference: input.reference?.trim().slice(0, 100) || null, createdBy: ctx.userId, voidedAt: null }));
      await this.audit.record(ctx, { action: 'finance.settlement', entityType: 'payment_settlement', entityId: s.id, detail: { branchId, salesDate: s.salesDate, amountMinor: s.amountMinor, feeMinor: s.feeMinor } }, m);
      return { id: s.id };
    });
  }

  async voidSettlement(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const s = await m.findOne(PaymentSettlementEntity, { where: { tenantId: ctx.tenantId, id } });
      if (!s) throw new NotFoundException('Not found');
      assertBranchAccess(ctx, s.branchId);
      if (s.voidedAt) return;
      await m.update(PaymentSettlementEntity, { id: s.id, tenantId: ctx.tenantId }, { voidedAt: new Date() });
      await this.audit.record(ctx, { action: 'finance.settlement_void', entityType: 'payment_settlement', entityId: s.id, detail: { amountMinor: s.amountMinor } }, m);
    });
  }

  private async paidOrders(tenantId: string, branchIds: string[], from: string, to: string) {
    if (!branchIds.length) return [];
    return this.dataSource.getRepository(SalesOrderEntity).find({
      where: { tenantId, branchId: In(branchIds), status: In(['PAID', 'REFUNDED']), businessDate: Between(from, to) },
      select: { id: true, status: true, businessDate: true, totalMinor: true, taxMinor: true, snapshot: true },
    });
  }

  private async cardSalesByDay(tenantId: string, branchIds: string[], from: string, to: string) {
    const out = new Map<string, number>();
    for (const o of await this.paidOrders(tenantId, branchIds, from, to)) {
      for (const p of o.snapshot.payments ?? []) {
        if (p.status !== 'APPROVED' || (p.method !== 'CARD_TERMINAL' && p.method !== 'CARD_INTEGRATED')) continue;
        out.set(o.businessDate, (out.get(o.businessDate) ?? 0) + p.amountMinor);
      }
    }
    return out;
  }

  // ---------- reports ----------

  /** One line per trading day: sales, how they were paid, money spent. */
  async dailyFinance(ctx: TenantContext, from: string, to: string, branchId?: string) {
    this.period(from, to);
    const ids = await this.branchIds(ctx, branchId);
    const days = new Map<string, { date: string; salesMinor: number; taxMinor: number; refundsMinor: number; cashMinor: number; cardMinor: number; voucherMinor: number; expensesMinor: number; pettyCashSpentMinor: number }>();
    const day = (date: string) => {
      let d = days.get(date);
      if (!d) days.set(date, (d = { date, salesMinor: 0, taxMinor: 0, refundsMinor: 0, cashMinor: 0, cardMinor: 0, voucherMinor: 0, expensesMinor: 0, pettyCashSpentMinor: 0 }));
      return d;
    };
    for (const o of await this.paidOrders(ctx.tenantId, ids, from, to)) {
      const d = day(o.businessDate);
      if (o.status === 'PAID') {
        d.salesMinor += o.totalMinor;
        d.taxMinor += o.taxMinor;
      } else d.refundsMinor += o.totalMinor;
      for (const p of o.snapshot.payments ?? []) {
        if (p.status !== 'APPROVED') continue;
        if (p.method === 'CASH') d.cashMinor += p.amountMinor;
        else if (p.method === 'VOUCHER') d.voucherMinor += p.amountMinor;
        else d.cardMinor += p.amountMinor;
      }
    }
    const spent = ids.length ? await this.dataSource.getRepository(ExpenseEntity).find({ where: { tenantId: ctx.tenantId, branchId: In(ids), kind: 'EXPENSE', voidedAt: IsNull(), date: Between(from, to) } }) : [];
    for (const e of spent) {
      const d = day(e.date);
      d.expensesMinor += e.amountMinor;
      if (e.method === 'PETTY_CASH') d.pettyCashSpentMinor += e.amountMinor;
    }
    return { from, to, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
  }

  /**
   * A simple profit and loss: sales without tax, less what the food cost
   * (stock used, from the stock records), less expenses by category. An
   * estimate for running the business; the accountant's figures win.
   */
  async profitAndLoss(ctx: TenantContext, from: string, to: string, branchId?: string) {
    this.period(from, to);
    const ids = await this.branchIds(ctx, branchId);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    let salesMinor = 0;
    let taxMinor = 0;
    let refundsMinor = 0;
    let refundTaxMinor = 0;
    for (const o of await this.paidOrders(ctx.tenantId, ids, from, to)) {
      if (o.status === 'PAID') {
        salesMinor += o.totalMinor;
        taxMinor += o.taxMinor;
      } else {
        refundsMinor += o.totalMinor;
        refundTaxMinor += o.taxMinor;
      }
    }
    const netSalesMinor = salesMinor - taxMinor - (refundsMinor - refundTaxMinor);
    const food = await this.stock.foodCost(ctx, from, to, branchId);
    const costOfSalesMinor = food.actualCostMinor;
    const cats = new Map((await this.categories(ctx)).map((c) => [c.id, c.name]));
    const spent = ids.length ? await this.dataSource.getRepository(ExpenseEntity).find({ where: { tenantId: ctx.tenantId, branchId: In(ids), kind: 'EXPENSE', voidedAt: IsNull(), date: Between(from, to) } }) : [];
    const byCat = new Map<string, number>();
    for (const e of spent) byCat.set(cats.get(e.categoryId!) ?? '?', (byCat.get(cats.get(e.categoryId!) ?? '?') ?? 0) + e.amountMinor);
    const expenses = [...byCat.entries()].map(([name, amountMinor]) => ({ name, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor);
    const expensesMinor = expenses.reduce((s, e) => s + e.amountMinor, 0);
    const grossProfitMinor = netSalesMinor - costOfSalesMinor;
    return {
      from,
      to,
      currencyCode: tenant.currencyCode,
      kind: 'ESTIMATE' as const,
      salesMinor,
      taxMinor: taxMinor - refundTaxMinor,
      refundsMinor,
      netSalesMinor,
      costOfSalesMinor,
      costOfSalesSource: costOfSalesMinor > 0 ? 'STOCK_USED' : 'NO_STOCK_RECORDS',
      grossProfitMinor,
      expenses,
      expensesMinor,
      netProfitMinor: grossProfitMinor - expensesMinor,
      marginBp: netSalesMinor > 0 ? Math.round(((grossProfitMinor - expensesMinor) / netSalesMinor) * 10_000) : null,
    };
  }
}
