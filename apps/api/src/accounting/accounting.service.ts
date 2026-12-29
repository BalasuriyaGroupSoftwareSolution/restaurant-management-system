import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { ExpenseCategoryEntity, ExpenseEntity, PaymentSettlementEntity } from '../finance/finance.entities.js';
import { AuditService } from '../audit/audit.service.js';
import { csvCell } from '../vouchers/voucher-rules.js';
import { AccountMappingEntity } from './accounting.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;

/** The accounts every restaurant has, with suggested codes it can change. */
export const BASE_ACCOUNTS: { key: string; code: string; name: string; help: string }[] = [
  { key: 'SALES', code: '4000', name: 'Food and drink sales', help: 'Sales without VAT' },
  { key: 'SERVICE_CHARGE', code: '4010', name: 'Service charge', help: 'Service charge on bills, without VAT' },
  { key: 'VAT_OUTPUT', code: '2200', name: 'VAT payable', help: 'VAT charged on sales' },
  { key: 'ROUNDING', code: '4090', name: 'Rounding and over-payments', help: 'Small differences between what was charged and what was paid' },
  { key: 'CASH', code: '1000', name: 'Cash in tills', help: 'Cash taken' },
  { key: 'CARD_CLEARING', code: '1100', name: 'Card payments to be received', help: 'Card payments until the bank pays them' },
  { key: 'VOUCHER_LIABILITY', code: '2300', name: 'Gift vouchers sold, not used', help: 'Vouchers used to pay' },
  { key: 'BANK', code: '1200', name: 'Bank', help: 'Bank account' },
  { key: 'PETTY_CASH', code: '1010', name: 'Petty cash', help: 'Petty cash box' },
  { key: 'COMPANY_CARD', code: '2100', name: 'Company card', help: 'Expenses paid by card' },
  { key: 'CARD_FEES', code: '6100', name: 'Card fees', help: 'Fees the card company kept' },
];

export interface JournalLine {
  key: string;
  code: string;
  account: string;
  debitMinor: number;
  creditMinor: number;
}
export interface JournalEntry {
  date: string;
  branchCode: string;
  journal: 'SALES' | 'EXPENSES' | 'PETTY_CASH' | 'CARD_SETTLEMENT';
  description: string;
  lines: JournalLine[];
}

/**
 * Accounting export (Phase 7): a balanced journal for each day and branch,
 * built from what DineFlow recorded, with the restaurant's own account
 * codes. Read only: it changes no records. Direct links to Xero or
 * QuickBooks need an app registered with them and are not built yet; the
 * CSV imports as manual journals.
 */
@Injectable()
export class AccountingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async accounts(ctx: TenantContext) {
    const [saved, cats] = await Promise.all([
      this.dataSource.getRepository(AccountMappingEntity).findBy({ tenantId: ctx.tenantId }),
      this.dataSource.getRepository(ExpenseCategoryEntity).find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } }),
    ]);
    const own = new Map(saved.map((s) => [s.key, s]));
    const base = BASE_ACCOUNTS.map((a) => ({ key: a.key, help: a.help, code: own.get(a.key)?.code ?? a.code, name: own.get(a.key)?.name ?? a.name, saved: own.has(a.key) }));
    const expense = cats.map((c, i) => {
      const key = `EXPENSE:${c.id}`;
      return { key, help: `Expense category${c.archivedAt ? ' (archived)' : ''}`, code: own.get(key)?.code ?? String(7000 + i * 10), name: own.get(key)?.name ?? c.name, saved: own.has(key) };
    });
    return [...base, ...expense];
  }

  async saveAccounts(ctx: TenantContext, rows: { key: string; code: string; name: string }[]) {
    const allowed = new Set((await this.accounts(ctx)).map((a) => a.key));
    for (const r of rows) {
      if (!allowed.has(r.key)) throw new BadRequestException(`Unknown account ${r.key}`);
      if (!r.code.trim() || !r.name.trim()) throw new BadRequestException('Every account needs a code and a name');
    }
    await this.dataSource.transaction(async (m) => {
      for (const r of rows) {
        const found = await m.findOne(AccountMappingEntity, { where: { tenantId: ctx.tenantId, key: r.key } });
        if (found) await m.update(AccountMappingEntity, { id: found.id }, { code: r.code.trim(), name: r.name.trim() });
        else await m.save(m.create(AccountMappingEntity, { tenantId: ctx.tenantId, key: r.key, code: r.code.trim(), name: r.name.trim() }));
      }
      await this.audit.record(ctx, { action: 'accounting.accounts', entityType: 'account_mapping', entityId: ctx.tenantId, detail: { changed: rows.map((r) => `${r.key}=${r.code}`) } }, m);
    });
    return this.accounts(ctx);
  }

  private async branches(ctx: TenantContext, branchId?: string) {
    const repo = this.dataSource.getRepository(BranchEntity);
    if (branchId) {
      assertBranchAccess(ctx, branchId);
      const b = await repo.findOneBy({ tenantId: ctx.tenantId, id: branchId });
      if (!b) throw new NotFoundException('Branch not found');
      return [b];
    }
    return ctx.branchId ? repo.findBy({ tenantId: ctx.tenantId, id: ctx.branchId }) : repo.find({ where: { tenantId: ctx.tenantId }, order: { code: 'ASC' } });
  }

  async journal(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    if (!from || !to || !DATE.test(from) || !DATE.test(to) || to < from) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at a time`);
    const branches = await this.branches(ctx, branchId);
    const ids = branches.map((b) => b.id);
    const codeOf = new Map(branches.map((b) => [b.id, b.code]));
    const acc = new Map((await this.accounts(ctx)).map((a) => [a.key, a]));
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const entries: JournalEntry[] = [];
    if (!ids.length) return { from, to, currencyCode: tenant.currencyCode, entries, totals: { debitMinor: 0, creditMinor: 0 } };

    const entry = (date: string, branch: string, journal: JournalEntry['journal'], description: string, amounts: [key: string, debit: number, credit: number][]) => {
      const lines = amounts
        .filter(([, d, c]) => d !== 0 || c !== 0)
        .map(([key, d, c]) => {
          // A negative amount on one side is posted on the other.
          const debit = d - c;
          const a = acc.get(key) ?? { code: '?', name: key };
          return { key, code: a.code, account: a.name, debitMinor: debit > 0 ? debit : 0, creditMinor: debit < 0 ? -debit : 0 };
        });
      if (lines.length) entries.push({ date, branchCode: codeOf.get(branch) ?? '', journal, description, lines });
    };

    // Sales: paid orders by trading day.
    const orders = await this.dataSource.getRepository(SalesOrderEntity).find({
      where: { tenantId: ctx.tenantId, branchId: In(ids), status: 'PAID', businessDate: Between(from, to) },
      select: { id: true, branchId: true, businessDate: true, netMinor: true, taxMinor: true, totalMinor: true, snapshot: true },
    });
    const sales = new Map<string, { date: string; branch: string; orders: number; net: number; service: number; tax: number; total: number; cash: number; card: number; voucher: number }>();
    for (const o of orders) {
      const k = `${o.businessDate}|${o.branchId}`;
      const s = sales.get(k) ?? { date: o.businessDate, branch: o.branchId, orders: 0, net: 0, service: 0, tax: 0, total: 0, cash: 0, card: 0, voucher: 0 };
      s.orders++;
      s.net += o.netMinor;
      s.service += o.snapshot.serviceCharge?.netMinor ?? 0;
      s.tax += o.taxMinor;
      s.total += o.totalMinor;
      for (const p of o.snapshot.payments ?? []) {
        if (p.status !== 'APPROVED') continue;
        if (p.method === 'CASH') s.cash += p.amountMinor;
        else if (p.method === 'VOUCHER') s.voucher += p.amountMinor;
        else s.card += p.amountMinor;
      }
      sales.set(k, s);
    }
    for (const s of sales.values()) {
      const paid = s.cash + s.card + s.voucher;
      // Sales net + VAT may differ from total by rounding; payments may differ from the total.
      const rounding = paid - s.net - s.tax;
      entry(s.date, s.branch, 'SALES', `Sales, ${s.orders} orders`, [
        ['CASH', s.cash, 0],
        ['CARD_CLEARING', s.card, 0],
        ['VOUCHER_LIABILITY', s.voucher, 0],
        ['SALES', 0, s.net - s.service],
        ['SERVICE_CHARGE', 0, s.service],
        ['VAT_OUTPUT', 0, s.tax],
        ['ROUNDING', 0, rounding],
      ]);
    }

    // Expenses and petty cash top-ups (voided ones are left out).
    const expenses = await this.dataSource.getRepository(ExpenseEntity).find({ where: { tenantId: ctx.tenantId, branchId: In(ids), voidedAt: IsNull(), date: Between(from, to) }, order: { date: 'ASC', createdAt: 'ASC' } });
    const PAID_FROM = { PETTY_CASH: 'PETTY_CASH', BANK: 'BANK', CARD: 'COMPANY_CARD' } as const;
    const exp = new Map<string, { date: string; branch: string; count: number; byCat: Map<string, number>; byMethod: Map<string, number> }>();
    for (const e of expenses) {
      if (e.kind === 'TOP_UP') {
        entry(e.date, e.branchId, 'PETTY_CASH', `Petty cash top-up${e.note ? `: ${e.note}` : ''}`, [
          ['PETTY_CASH', e.amountMinor, 0],
          ['BANK', 0, e.amountMinor],
        ]);
        continue;
      }
      const k = `${e.date}|${e.branchId}`;
      const g = exp.get(k) ?? { date: e.date, branch: e.branchId, count: 0, byCat: new Map(), byMethod: new Map() };
      g.count++;
      const cat = `EXPENSE:${e.categoryId}`;
      g.byCat.set(cat, (g.byCat.get(cat) ?? 0) + e.amountMinor);
      g.byMethod.set(PAID_FROM[e.method], (g.byMethod.get(PAID_FROM[e.method]) ?? 0) + e.amountMinor);
      exp.set(k, g);
    }
    for (const g of exp.values()) {
      entry(g.date, g.branch, 'EXPENSES', `Expenses, ${g.count} items`, [...[...g.byCat].map(([k, v]) => [k, v, 0] as [string, number, number]), ...[...g.byMethod].map(([k, v]) => [k, 0, v] as [string, number, number])]);
    }

    // Card money received from the bank, dated the day it arrived.
    const settlements = await this.dataSource.getRepository(PaymentSettlementEntity).find({ where: { tenantId: ctx.tenantId, branchId: In(ids), voidedAt: IsNull(), receivedOn: Between(from, to) }, order: { receivedOn: 'ASC' } });
    for (const s of settlements) {
      entry(s.receivedOn, s.branchId, 'CARD_SETTLEMENT', `${s.provider} for sales of ${s.salesDate}${s.reference ? ` (${s.reference})` : ''}`, [
        ['BANK', s.amountMinor, 0],
        ['CARD_FEES', s.feeMinor, 0],
        ['CARD_CLEARING', 0, s.amountMinor + s.feeMinor],
      ]);
    }

    const order = { SALES: 0, EXPENSES: 1, PETTY_CASH: 2, CARD_SETTLEMENT: 3 };
    entries.sort((a, b) => a.date.localeCompare(b.date) || a.branchCode.localeCompare(b.branchCode) || order[a.journal] - order[b.journal]);
    const lines = entries.flatMap((e) => e.lines);
    return { from, to, currencyCode: tenant.currencyCode, entries, totals: { debitMinor: lines.reduce((s, l) => s + l.debitMinor, 0), creditMinor: lines.reduce((s, l) => s + l.creditMinor, 0) } };
  }

  /** Manual journal lines; amounts in currency units with two decimals. */
  async journalCsv(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const j = await this.journal(ctx, from, to, branchId);
    const amount = (minor: number) => (minor ? (minor / 100).toFixed(2) : '');
    const rows = [['Date', 'Journal', 'Reference', 'Branch', 'Account code', 'Account name', 'Description', 'Debit', 'Credit', 'Currency'].map(csvCell).join(',')];
    j.entries.forEach((e, i) => {
      const ref = `DF-${e.date.replace(/-/g, '')}-${e.branchCode}-${String(i + 1).padStart(4, '0')}`;
      for (const l of e.lines) rows.push([csvCell(e.date), csvCell(e.journal), csvCell(ref), csvCell(e.branchCode), csvCell(l.code), csvCell(l.account), csvCell(e.description), amount(l.debitMinor), amount(l.creditMinor), csvCell(j.currencyCode)].join(','));
    });
    return rows.join('\r\n') + '\r\n';
  }
}
