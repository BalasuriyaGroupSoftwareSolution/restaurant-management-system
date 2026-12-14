import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, In } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { csvCell } from '../vouchers/voucher-rules.js';
import { FranchiseAgreementEntity, RoyaltyStatementEntity } from './franchise.entities.js';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const hash = (code: string) => createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
const lastDay = (period: string) => {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** Rounded half up, in minor units. */
const share = (amount: number, bp: number) => Math.round((amount * bp) / 10_000);

export interface AgreementInput {
  franchiseeName: string;
  royaltyBp: number;
  marketingBp?: number;
  monthlyFeeMinor?: number;
  startsOn: string;
}

/**
 * Franchise (Phase 7). The franchisor sets the terms and invites a
 * franchisee; the franchisee's owner accepts with the code. After that the
 * franchisor sees only monthly sales totals for royalties, never orders,
 * customers or staff. Issued statements never change.
 */
@Injectable()
export class FranchiseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private check(input: AgreementInput) {
    if (!input.franchiseeName.trim()) throw new BadRequestException('Give the franchisee a name');
    for (const [label, bp] of [['Royalty', input.royaltyBp], ['Marketing fund', input.marketingBp ?? 0]] as const)
      if (!Number.isInteger(bp) || bp < 0 || bp > 5000) throw new BadRequestException(`${label}: 0% to 50%`);
    if (!Number.isSafeInteger(input.monthlyFeeMinor ?? 0) || (input.monthlyFeeMinor ?? 0) < 0) throw new BadRequestException('Monthly fee must be 0 or more');
    if (!DATE.test(input.startsOn)) throw new BadRequestException('Starts on: YYYY-MM-DD');
  }

  private newCode() {
    const raw = randomBytes(8).toString('base64url').replace(/[^A-Za-z0-9]/g, '').toUpperCase().padEnd(8, 'X').slice(0, 8);
    return `FR-${raw.slice(0, 4)}-${raw.slice(4)}`;
  }

  async agreements(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(FranchiseAgreementEntity).find({ where: { tenantId: ctx.tenantId }, order: { status: 'ASC', franchiseeName: 'ASC' } });
    const ids = rows.map((r) => r.franchiseeTenantId).filter((x): x is string => !!x);
    const tenants = ids.length ? await this.dataSource.getRepository(TenantEntity).findBy({ id: In(ids) }) : [];
    const name = new Map(tenants.map((t) => [t.id, t.name]));
    return rows.map((a) => ({
      id: a.id,
      franchiseeName: a.franchiseeName,
      linkedRestaurant: a.franchiseeTenantId ? (name.get(a.franchiseeTenantId) ?? null) : null,
      royaltyBp: a.royaltyBp,
      marketingBp: a.marketingBp,
      monthlyFeeMinor: a.monthlyFeeMinor,
      startsOn: a.startsOn,
      status: a.status,
      acceptedAt: a.acceptedAt?.toISOString() ?? null,
    }));
  }

  async create(ctx: TenantContext, input: AgreementInput) {
    this.check(input);
    const code = this.newCode();
    const a = await this.dataSource.transaction(async (m) => {
      const saved = await m.save(
        m.create(FranchiseAgreementEntity, { tenantId: ctx.tenantId, franchiseeName: input.franchiseeName.trim().slice(0, 120), franchiseeTenantId: null, inviteHash: hash(code), royaltyBp: input.royaltyBp, marketingBp: input.marketingBp ?? 0, monthlyFeeMinor: input.monthlyFeeMinor ?? 0, startsOn: input.startsOn, status: 'INVITED', acceptedAt: null, acceptedBy: null, endedAt: null }),
      );
      await this.audit.record(ctx, { action: 'franchise.invite', entityType: 'franchise_agreement', entityId: saved.id, detail: { franchiseeName: saved.franchiseeName, royaltyBp: saved.royaltyBp, marketingBp: saved.marketingBp, monthlyFeeMinor: saved.monthlyFeeMinor } }, m);
      return saved;
    });
    return { id: a.id, inviteCode: code };
  }

  private async own(ctx: TenantContext, id: string) {
    const a = await this.dataSource.getRepository(FranchiseAgreementEntity).findOneBy({ tenantId: ctx.tenantId, id });
    if (!a) throw new NotFoundException('Agreement not found');
    return a;
  }

  /** New terms apply to statements worked out from now on; issued ones keep theirs. */
  async update(ctx: TenantContext, id: string, input: AgreementInput) {
    this.check(input);
    const a = await this.own(ctx, id);
    if (a.status === 'ENDED') throw new ConflictException('This agreement has ended');
    const before = { royaltyBp: a.royaltyBp, marketingBp: a.marketingBp, monthlyFeeMinor: a.monthlyFeeMinor, startsOn: a.startsOn };
    Object.assign(a, { franchiseeName: input.franchiseeName.trim().slice(0, 120), royaltyBp: input.royaltyBp, marketingBp: input.marketingBp ?? 0, monthlyFeeMinor: input.monthlyFeeMinor ?? 0, startsOn: input.startsOn });
    await this.dataSource.transaction(async (m) => {
      await m.save(a);
      await this.audit.record(ctx, { action: 'franchise.terms', entityType: 'franchise_agreement', entityId: a.id, detail: { before, after: { royaltyBp: a.royaltyBp, marketingBp: a.marketingBp, monthlyFeeMinor: a.monthlyFeeMinor, startsOn: a.startsOn } } }, m);
    });
    return { ok: true };
  }

  async newInvite(ctx: TenantContext, id: string) {
    const a = await this.own(ctx, id);
    if (a.status !== 'INVITED') throw new ConflictException('Only an invite that is not yet accepted gets a new code');
    const code = this.newCode();
    a.inviteHash = hash(code);
    await this.dataSource.getRepository(FranchiseAgreementEntity).save(a);
    await this.audit.record(ctx, { action: 'franchise.new_code', entityType: 'franchise_agreement', entityId: a.id, detail: {} });
    return { id: a.id, inviteCode: code };
  }

  async end(ctx: TenantContext, id: string) {
    const a = await this.own(ctx, id);
    if (a.status === 'ENDED') throw new ConflictException('Already ended');
    Object.assign(a, { status: 'ENDED', inviteHash: null, endedAt: new Date() });
    await this.dataSource.getRepository(FranchiseAgreementEntity).save(a);
    await this.audit.record(ctx, { action: 'franchise.end', entityType: 'franchise_agreement', entityId: a.id, detail: {} });
    return { ok: true };
  }

  /** The franchisee's owner accepts. Their restaurant stays their own account. */
  async join(ctx: TenantContext, code: string) {
    return this.dataSource.transaction(async (m) => {
      const a = await m.findOne(FranchiseAgreementEntity, { where: { inviteHash: hash(code) }, lock: { mode: 'pessimistic_write' } });
      if (!a || a.status !== 'INVITED') throw new NotFoundException('That code is not valid. Ask the franchisor for a new one.');
      if (a.tenantId === ctx.tenantId) throw new BadRequestException('A restaurant cannot be its own franchisee');
      if (await m.exists(FranchiseAgreementEntity, { where: { franchiseeTenantId: ctx.tenantId, status: 'ACTIVE' } })) throw new ConflictException('This restaurant already belongs to a franchise');
      Object.assign(a, { franchiseeTenantId: ctx.tenantId, inviteHash: null, status: 'ACTIVE', acceptedAt: new Date(), acceptedBy: ctx.userId });
      await m.save(a);
      await this.audit.record({ ...ctx, tenantId: a.tenantId }, { action: 'franchise.accepted', entityType: 'franchise_agreement', entityId: a.id, detail: { franchiseeTenantId: ctx.tenantId } }, m);
      await this.audit.record(ctx, { action: 'franchise.joined', entityType: 'franchise_agreement', entityId: a.id, detail: { franchisorTenantId: a.tenantId } }, m);
      const franchisor = await m.findOneByOrFail(TenantEntity, { id: a.tenantId });
      return { franchisor: franchisor.name, royaltyBp: a.royaltyBp, marketingBp: a.marketingBp, monthlyFeeMinor: a.monthlyFeeMinor };
    });
  }

  private statementView(s: RoyaltyStatementEntity, franchiseeName?: string) {
    return { id: s.id, period: s.period, franchiseeName: franchiseeName ?? null, orders: s.orders, netSalesMinor: s.netSalesMinor, royaltyBp: s.royaltyBp, marketingBp: s.marketingBp, royaltyMinor: s.royaltyMinor, marketingMinor: s.marketingMinor, monthlyFeeMinor: s.monthlyFeeMinor, totalMinor: s.totalMinor, status: s.status, issuedAt: s.issuedAt?.toISOString() ?? null };
  }

  /** What the franchisee sees: the terms and the statements issued to them. */
  async mine(ctx: TenantContext) {
    const a = await this.dataSource.getRepository(FranchiseAgreementEntity).findOne({ where: { franchiseeTenantId: ctx.tenantId, status: 'ACTIVE' } });
    if (!a) return { agreement: null, statements: [] };
    const franchisor = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: a.tenantId });
    const statements = await this.dataSource.getRepository(RoyaltyStatementEntity).find({ where: { agreementId: a.id, franchiseeTenantId: ctx.tenantId, status: 'ISSUED' }, order: { period: 'DESC' } });
    return { agreement: { franchisor: franchisor.name, royaltyBp: a.royaltyBp, marketingBp: a.marketingBp, monthlyFeeMinor: a.monthlyFeeMinor, startsOn: a.startsOn, acceptedAt: a.acceptedAt?.toISOString() ?? null }, statements: statements.map((s) => this.statementView(s)) };
  }

  /** Works out (or again) the drafts for every active franchisee for a month. Issued ones are left alone. */
  async generate(ctx: TenantContext, period: string) {
    if (!PERIOD.test(period)) throw new BadRequestException('Month: YYYY-MM');
    const from = `${period}-01`;
    const to = lastDay(period);
    const agreements = await this.dataSource.getRepository(FranchiseAgreementEntity).findBy({ tenantId: ctx.tenantId, status: 'ACTIVE' });
    await this.dataSource.transaction(async (m) => {
      for (const a of agreements) {
        if (!a.franchiseeTenantId || a.startsOn > to) continue;
        const existing = await m.findOne(RoyaltyStatementEntity, { where: { agreementId: a.id, period }, lock: { mode: 'pessimistic_write' } });
        if (existing?.status === 'ISSUED') continue;
        // Paid sales without VAT, from the agreement's start date.
        const [row] = (await m.query(
          `SELECT count(*)::int AS orders, coalesce(sum("netMinor"), 0)::bigint AS net FROM sales_order WHERE "tenantId" = $1 AND status = 'PAID' AND "businessDate" BETWEEN $2 AND $3`,
          [a.franchiseeTenantId, from > a.startsOn ? from : a.startsOn, to],
        )) as { orders: number; net: string }[];
        const net = Number(row?.net ?? 0);
        const royaltyMinor = share(net, a.royaltyBp);
        const marketingMinor = share(net, a.marketingBp);
        const fields = { tenantId: ctx.tenantId, franchiseeTenantId: a.franchiseeTenantId, agreementId: a.id, period, orders: row?.orders ?? 0, netSalesMinor: net, royaltyBp: a.royaltyBp, marketingBp: a.marketingBp, royaltyMinor, marketingMinor, monthlyFeeMinor: a.monthlyFeeMinor, totalMinor: royaltyMinor + marketingMinor + a.monthlyFeeMinor, status: 'DRAFT' as const, issuedAt: null, issuedBy: null };
        await m.save(existing ? Object.assign(existing, fields) : m.create(RoyaltyStatementEntity, fields));
      }
      await this.audit.record(ctx, { action: 'franchise.statements', entityType: 'royalty_statement', entityId: ctx.tenantId, detail: { period } }, m);
    });
    return this.statements(ctx, period);
  }

  async statements(ctx: TenantContext, period: string) {
    if (!PERIOD.test(period)) throw new BadRequestException('Month: YYYY-MM');
    const rows = await this.dataSource.getRepository(RoyaltyStatementEntity).find({ where: { tenantId: ctx.tenantId, period } });
    const agreements = await this.dataSource.getRepository(FranchiseAgreementEntity).findBy({ tenantId: ctx.tenantId });
    const name = new Map(agreements.map((a) => [a.id, a.franchiseeName]));
    const list = rows.map((s) => this.statementView(s, name.get(s.agreementId))).sort((a, b) => (a.franchiseeName ?? '').localeCompare(b.franchiseeName ?? ''));
    return { period, statements: list, totals: { netSalesMinor: list.reduce((s, r) => s + r.netSalesMinor, 0), totalMinor: list.reduce((s, r) => s + r.totalMinor, 0) } };
  }

  /** Issues a draft once the month is over. After this it never changes. */
  async issue(ctx: TenantContext, id: string) {
    return this.dataSource.transaction(async (m) => {
      const s = await m.findOne(RoyaltyStatementEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!s) throw new NotFoundException('Statement not found');
      if (s.status === 'ISSUED') throw new ConflictException('Already issued');
      if (new Date().toISOString().slice(0, 10) <= lastDay(s.period)) throw new ConflictException('A month can be issued once it is over');
      Object.assign(s, { status: 'ISSUED', issuedAt: new Date(), issuedBy: ctx.userId });
      await m.save(s);
      await this.audit.record(ctx, { action: 'franchise.issue', entityType: 'royalty_statement', entityId: s.id, detail: { period: s.period, totalMinor: s.totalMinor } }, m);
      return this.statementView(s);
    });
  }

  async statementsCsv(ctx: TenantContext, period: string) {
    const { statements } = await this.statements(ctx, period);
    const pct = (bp: number) => (bp / 100).toFixed(2);
    const money = (minor: number) => (minor / 100).toFixed(2);
    const rows = [['Month', 'Franchisee', 'Status', 'Orders', 'Sales without VAT', 'Royalty %', 'Royalty', 'Marketing %', 'Marketing fund', 'Monthly fee', 'Total due'].map(csvCell).join(',')];
    for (const s of statements) rows.push([csvCell(s.period), csvCell(s.franchiseeName), csvCell(s.status), s.orders, money(s.netSalesMinor), pct(s.royaltyBp), money(s.royaltyMinor), pct(s.marketingBp), money(s.marketingMinor), money(s.monthlyFeeMinor), money(s.totalMinor)].join(','));
    return rows.join('\r\n') + '\r\n';
  }
}
