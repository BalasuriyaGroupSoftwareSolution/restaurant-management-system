import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { MARKET_SOURCES, MarketCompetitorEntity, MarketPriceEntity, type MarketSource } from './market-insight.entities.js';

/** Shown with every comparison, so nobody mistakes it for more than it is. */
export const MARKET_BASIS = 'Based only on public prices you entered (menus, websites, delivery apps, visits). DineFlow does not collect or hold other restaurants\' private data.';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A price older than this is marked as possibly out of date. */
const STALE_DAYS = 90;
/** Within this share of the middle price counts as "in line". */
const IN_LINE_BP = 500;
const clean = (v: string | null | undefined, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export interface CompetitorInput {
  name: string;
  area?: string | null;
  cuisine?: string | null;
  notes?: string | null;
  active?: boolean;
}
export interface PriceInput {
  competitorId: string;
  itemName: string;
  productId?: string | null;
  priceMinor: number;
  observedOn: string;
  source: MarketSource;
  sourceNote?: string | null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};

/**
 * E8 market insights: how our menu prices sit against other restaurants'
 * public prices, as the owner records them. Nothing here is gathered
 * automatically, and nothing claims private competitor data.
 */
@Injectable()
export class MarketInsightService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private competitorView(c: MarketCompetitorEntity, prices = 0, lastSeen: string | null = null) {
    return { id: c.id, name: c.name, area: c.area, cuisine: c.cuisine, notes: c.notes, active: c.active, prices, lastSeen };
  }

  async competitors(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(MarketCompetitorEntity).find({ where: { tenantId: ctx.tenantId }, order: { active: 'DESC', name: 'ASC' } });
    const counts = (await this.dataSource.query(`SELECT "competitorId" AS id, count(*)::int AS n, max("observedOn")::text AS last FROM market_price WHERE "tenantId" = $1 GROUP BY 1`, [ctx.tenantId])) as { id: string; n: number; last: string }[];
    const by = new Map(counts.map((c) => [c.id, c]));
    return rows.map((c) => this.competitorView(c, by.get(c.id)?.n ?? 0, by.get(c.id)?.last ?? null));
  }

  private check(input: CompetitorInput) {
    if (!input.name?.trim()) throw new BadRequestException('Give the restaurant a name');
  }

  async createCompetitor(ctx: TenantContext, input: CompetitorInput) {
    this.check(input);
    const repo = this.dataSource.getRepository(MarketCompetitorEntity);
    try {
      const c = await repo.save(repo.create({ tenantId: ctx.tenantId, name: input.name.trim().slice(0, 120), area: clean(input.area, 120), cuisine: clean(input.cuisine, 80), notes: clean(input.notes, 300), active: input.active ?? true }));
      await this.audit.record(ctx, { action: 'market.competitor_added', entityType: 'market_competitor', entityId: c.id, detail: { name: c.name } });
      return this.competitorView(c);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('That restaurant is already on your list');
      throw e;
    }
  }

  private async competitor(ctx: TenantContext, id: string) {
    const c = await this.dataSource.getRepository(MarketCompetitorEntity).findOneBy({ tenantId: ctx.tenantId, id });
    if (!c) throw new NotFoundException('Restaurant not found');
    return c;
  }

  async updateCompetitor(ctx: TenantContext, id: string, input: CompetitorInput) {
    this.check(input);
    const c = await this.competitor(ctx, id);
    Object.assign(c, { name: input.name.trim().slice(0, 120), area: clean(input.area, 120), cuisine: clean(input.cuisine, 80), notes: clean(input.notes, 300), active: input.active ?? c.active });
    try {
      await this.dataSource.getRepository(MarketCompetitorEntity).save(c);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('That restaurant is already on your list');
      throw e;
    }
    return this.competitorView(c);
  }

  async prices(ctx: TenantContext, competitorId?: string) {
    const rows = await this.dataSource.getRepository(MarketPriceEntity).find({ where: { tenantId: ctx.tenantId, ...(competitorId ? { competitorId } : {}) }, order: { observedOn: 'DESC', createdAt: 'DESC' }, take: 500 });
    const comp = new Map((await this.dataSource.getRepository(MarketCompetitorEntity).findBy({ tenantId: ctx.tenantId })).map((c) => [c.id, c.name]));
    const pids = [...new Set(rows.map((r) => r.productId).filter((x): x is string => !!x))];
    const prod = new Map(pids.length ? (await this.dataSource.getRepository(ProductEntity).findBy({ tenantId: ctx.tenantId, id: In(pids) })).map((p) => [p.id, p.name]) : []);
    return rows.map((r) => ({ id: r.id, competitorId: r.competitorId, competitor: comp.get(r.competitorId) ?? null, itemName: r.itemName, productId: r.productId, productName: r.productId ? (prod.get(r.productId) ?? null) : null, priceMinor: r.priceMinor, observedOn: r.observedOn, source: r.source, sourceNote: r.sourceNote }));
  }

  async addPrice(ctx: TenantContext, input: PriceInput) {
    await this.competitor(ctx, input.competitorId);
    if (!input.itemName?.trim()) throw new BadRequestException('Which dish?');
    if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor <= 0) throw new BadRequestException('Price must be more than 0');
    if (!DATE.test(input.observedOn) || Number.isNaN(Date.parse(input.observedOn))) throw new BadRequestException('Seen on: YYYY-MM-DD');
    if (input.observedOn > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new BadRequestException('Seen on cannot be in the future');
    if (!MARKET_SOURCES.includes(input.source)) throw new BadRequestException('Where was it seen?');
    if (input.productId && !(await this.dataSource.getRepository(ProductEntity).existsBy({ tenantId: ctx.tenantId, id: input.productId, archivedAt: IsNull() }))) throw new BadRequestException('That dish is not on your menu');
    const repo = this.dataSource.getRepository(MarketPriceEntity);
    const p = await repo.save(repo.create({ tenantId: ctx.tenantId, competitorId: input.competitorId, itemName: input.itemName.trim().slice(0, 120), productId: input.productId ?? null, priceMinor: input.priceMinor, observedOn: input.observedOn, source: input.source, sourceNote: clean(input.sourceNote, 300), enteredBy: ctx.userId }));
    return { id: p.id };
  }

  /** A price typed in wrongly can be removed; it is the owner's own note, not a ledger. */
  async removePrice(ctx: TenantContext, id: string) {
    const repo = this.dataSource.getRepository(MarketPriceEntity);
    const p = await repo.findOneBy({ tenantId: ctx.tenantId, id });
    if (!p) throw new NotFoundException('Price not found');
    await repo.delete({ id: p.id, tenantId: ctx.tenantId });
    await this.audit.record(ctx, { action: 'market.price_removed', entityType: 'market_price', entityId: p.id, detail: { itemName: p.itemName, priceMinor: p.priceMinor, observedOn: p.observedOn } });
    return { ok: true };
  }

  /**
   * Our menu price for each dish that has public prices linked to it,
   * against the latest price from each restaurant. Prices older than 90
   * days are marked; restaurants switched off are left out.
   */
  async comparison(ctx: TenantContext, today = new Date().toISOString().slice(0, 10)) {
    const active = await this.dataSource.getRepository(MarketCompetitorEntity).findBy({ tenantId: ctx.tenantId, active: true });
    const comp = new Map(active.map((c) => [c.id, c]));
    const rows = comp.size ? await this.dataSource.getRepository(MarketPriceEntity).find({ where: { tenantId: ctx.tenantId, competitorId: In([...comp.keys()]) }, order: { observedOn: 'DESC', createdAt: 'DESC' } }) : [];
    const linked = rows.filter((r) => r.productId);
    const pids = [...new Set(linked.map((r) => r.productId!))];
    const products = pids.length ? await this.dataSource.getRepository(ProductEntity).findBy({ tenantId: ctx.tenantId, id: In(pids), archivedAt: IsNull() }) : [];
    const variants = pids.length ? await this.dataSource.getRepository(ProductVariantEntity).findBy({ tenantId: ctx.tenantId, productId: In(pids), archivedAt: IsNull() }) : [];
    const staleBefore = new Date(Date.parse(today) - STALE_DAYS * 86_400_000).toISOString().slice(0, 10);
    const items = products.map((p) => {
      // A dish with sizes compares on its cheapest size, as menus usually show "from".
      const vs = variants.filter((v) => v.productId === p.id).map((v) => v.priceMinor);
      const ours = vs.length ? Math.min(...vs) : p.priceMinor;
      const seen = new Set<string>();
      const theirs = linked
        .filter((r) => r.productId === p.id && !seen.has(r.competitorId) && seen.add(r.competitorId))
        .map((r) => ({ competitor: comp.get(r.competitorId)!.name, area: comp.get(r.competitorId)!.area, itemName: r.itemName, priceMinor: r.priceMinor, observedOn: r.observedOn, source: r.source, sourceNote: r.sourceNote, stale: r.observedOn < staleBefore }));
      const prices = theirs.map((t) => t.priceMinor);
      const mid = median(prices);
      const diffBp = Math.round(((ours - mid) * 10_000) / mid);
      return {
        productId: p.id,
        name: p.name,
        ourPriceMinor: ours,
        fromSizes: vs.length > 0,
        competitors: theirs,
        lowMinor: Math.min(...prices),
        medianMinor: mid,
        highMinor: Math.max(...prices),
        diffBp,
        position: Math.abs(diffBp) <= IN_LINE_BP ? ('IN_LINE' as const) : diffBp > 0 ? ('ABOVE' as const) : ('BELOW' as const),
        allStale: theirs.every((t) => t.stale),
      };
    });
    items.sort((a, b) => b.diffBp - a.diffBp);
    return {
      basis: 'PUBLIC_DATA_ENTERED' as const,
      note: MARKET_BASIS,
      staleAfterDays: STALE_DAYS,
      competitors: active.length,
      unlinkedPrices: rows.length - linked.length,
      summary: { compared: items.length, above: items.filter((i) => i.position === 'ABOVE').length, inLine: items.filter((i) => i.position === 'IN_LINE').length, below: items.filter((i) => i.position === 'BELOW').length },
      items,
    };
  }
}
