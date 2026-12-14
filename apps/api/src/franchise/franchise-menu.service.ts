import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import type { PriceMode, TaxCategory } from '@dineflow/tax-core';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { ModifierGroupEntity } from '../catalog/entities/modifier-group.entity.js';
import { ModifierEntity } from '../catalog/entities/modifier.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { ProductModifierGroupEntity } from '../catalog/entities/product-modifier-group.entity.js';
import { CategoryService } from '../catalog/categories/category.service.js';
import { ProductService } from '../catalog/products/product.service.js';
import { ModifierGroupService } from '../catalog/modifiers/modifier-group.service.js';
import { FranchiseAgreementEntity, FranchiseMenuLinkEntity, FranchiseMenuReleaseEntity, type CentralMenu } from './franchise.entities.js';

type Kind = FranchiseMenuLinkEntity['kind'];

export interface ApplyInput {
  version: number;
  /** Keep the franchisee's own prices on items they already have. */
  keepMyPrices?: boolean;
  /** Archive items the head office took off its menu. */
  removeDropped?: boolean;
}

/**
 * The head office's central menu (Phase 7). The franchisor sends a version
 * of its menu; each franchisee sees it and takes it in when they choose.
 * Taking it in adds and updates the franchisee's own menu rows through the
 * normal menu services, so tills get the change the usual way. The
 * franchisee's own extra items are never touched, and the franchisor never
 * writes into a franchisee's account.
 */
@Injectable()
export class FranchiseMenuService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly categories: CategoryService,
    private readonly products: ProductService,
    private readonly groups: ModifierGroupService,
  ) {}

  /** The franchisor's menu as it is now, ready to send. Photos, SKUs, barcodes and branch prices stay local. */
  private async snapshot(tenantId: string): Promise<CentralMenu> {
    const ds = this.dataSource;
    const cats = await ds.getRepository(MenuCategoryEntity).find({ where: { tenantId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', name: 'ASC' } });
    const groups = await ds.getRepository(ModifierGroupEntity).find({ where: { tenantId, archivedAt: IsNull() }, order: { name: 'ASC' } });
    const mods = groups.length ? await ds.getRepository(ModifierEntity).find({ where: { tenantId, groupId: In(groups.map((g) => g.id)), archivedAt: IsNull() }, order: { sortOrder: 'ASC', name: 'ASC' } }) : [];
    const products = await ds.getRepository(ProductEntity).find({ where: { tenantId, archivedAt: IsNull(), categoryId: In(cats.length ? cats.map((c) => c.id) : ['-']) }, order: { sortOrder: 'ASC', name: 'ASC' } });
    const ids = products.map((p) => p.id);
    const variants = ids.length ? await ds.getRepository(ProductVariantEntity).find({ where: { tenantId, productId: In(ids), archivedAt: IsNull() }, order: { sortOrder: 'ASC', name: 'ASC' } }) : [];
    const links = ids.length ? await ds.getRepository(ProductModifierGroupEntity).find({ where: { tenantId, productId: In(ids) } }) : [];
    const liveGroups = new Set(groups.map((g) => g.id));
    return {
      categories: cats.map((c) => ({ ref: c.id, name: c.name, sortOrder: c.sortOrder, color: c.color })),
      groups: groups.map((g) => ({
        ref: g.id,
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        modifiers: mods.filter((m) => m.groupId === g.id).map((m) => ({ ref: m.id, name: m.name, priceMinor: m.priceMinor, sortOrder: m.sortOrder })),
      })),
      products: products.map((p) => ({
        ref: p.id,
        categoryRef: p.categoryId,
        name: p.name,
        description: p.description,
        taxCategory: p.taxCategory,
        priceMode: p.priceMode,
        unitCode: p.unitCode,
        priceMinor: p.priceMinor,
        sortOrder: p.sortOrder,
        kitchenStation: p.kitchenStation,
        option1Name: p.option1Name,
        option2Name: p.option2Name,
        variants: variants.filter((v) => v.productId === p.id).map((v) => ({ ref: v.id, name: v.name, priceMinor: v.priceMinor, sortOrder: v.sortOrder, option1: v.option1, option2: v.option2 })),
        groupRefs: links.filter((l) => l.productId === p.id && liveGroups.has(l.groupId)).map((l) => l.groupId),
      })),
    };
  }

  /** The franchisor sends its menu as it is now to every franchisee, as a new version. */
  async publish(ctx: TenantContext, note?: string | null) {
    const menu = await this.snapshot(ctx.tenantId);
    if (!menu.products.length) throw new BadRequestException('Your menu has no items to send');
    return this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`franchise-menu:${ctx.tenantId}`]);
      const last = await m.findOne(FranchiseMenuReleaseEntity, { where: { tenantId: ctx.tenantId }, order: { version: 'DESC' } });
      const release = await m.save(m.create(FranchiseMenuReleaseEntity, { tenantId: ctx.tenantId, version: (last?.version ?? 0) + 1, note: note?.trim() || null, menu, productCount: menu.products.length, publishedBy: ctx.userId }));
      await this.audit.record(ctx, { action: 'franchise.menu_published', entityType: 'franchise_menu_release', entityId: release.id, detail: { version: release.version, products: release.productCount } }, m);
      return this.releaseView(release);
    });
  }

  private releaseView(r: FranchiseMenuReleaseEntity) {
    return { id: r.id, version: r.version, note: r.note, products: r.productCount, categories: r.menu.categories.length, publishedAt: r.createdAt.toISOString() };
  }

  /** The franchisor's versions, and which version each franchisee has taken in. */
  async releases(ctx: TenantContext) {
    const releases = await this.dataSource.getRepository(FranchiseMenuReleaseEntity).find({ where: { tenantId: ctx.tenantId }, order: { version: 'DESC' }, take: 20 });
    const agreements = await this.dataSource.getRepository(FranchiseAgreementEntity).find({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' }, order: { franchiseeName: 'ASC' } });
    const latest = releases[0]?.version ?? null;
    return {
      releases: releases.map((r) => this.releaseView(r)),
      franchisees: agreements.map((a) => ({ agreementId: a.id, name: a.franchiseeName, menuVersion: a.menuVersion, appliedAt: a.menuAppliedAt?.toISOString() ?? null, upToDate: latest !== null && a.menuVersion === latest })),
    };
  }

  private async agreementOf(tenantId: string) {
    const a = await this.dataSource.getRepository(FranchiseAgreementEntity).findOne({ where: { franchiseeTenantId: tenantId, status: 'ACTIVE' } });
    if (!a) throw new NotFoundException('This restaurant is not part of a franchise');
    return a;
  }

  private async linksOf(tenantId: string) {
    const rows = await this.dataSource.getRepository(FranchiseMenuLinkEntity).find({ where: { tenantId } });
    const map = new Map<string, string>();
    for (const l of rows) map.set(`${l.kind}:${l.sourceRef}`, l.localId);
    return map;
  }

  /** What the franchisee sees: the newest head-office menu and what taking it in would change. */
  async incoming(ctx: TenantContext) {
    const a = await this.agreementOf(ctx.tenantId);
    const release = await this.dataSource.getRepository(FranchiseMenuReleaseEntity).findOne({ where: { tenantId: a.tenantId }, order: { version: 'DESC' } });
    const franchisor = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: a.tenantId });
    if (!release) return { franchisor: franchisor.name, appliedVersion: a.menuVersion, latest: null };
    const links = await this.linksOf(ctx.tenantId);
    const live = new Set((await this.dataSource.getRepository(ProductEntity).find({ select: { id: true }, where: { tenantId: ctx.tenantId, archivedAt: IsNull() } })).map((p) => p.id));
    const sent = new Set(release.menu.products.map((p) => p.ref));
    const fresh = release.menu.products.filter((p) => !links.has(`PRODUCT:${p.ref}`) || !live.has(links.get(`PRODUCT:${p.ref}`)!));
    const dropped = [...links.entries()].filter(([k, id]) => k.startsWith('PRODUCT:') && !sent.has(k.slice(8)) && live.has(id)).length;
    return {
      franchisor: franchisor.name,
      appliedVersion: a.menuVersion,
      appliedAt: a.menuAppliedAt?.toISOString() ?? null,
      latest: {
        ...this.releaseView(release),
        newItems: fresh.map((p) => p.name),
        updatedItems: release.menu.products.length - fresh.length,
        droppedItems: dropped,
        items: release.menu.products.map((p) => ({ name: p.name, priceMinor: p.priceMinor, variants: p.variants.map((v) => ({ name: v.name, priceMinor: v.priceMinor })) })),
      },
    };
  }

  /**
   * The franchisee takes a version in. Safe to run again: rows already
   * linked are updated, not added twice. Items that cannot be added (for
   * example a tax category this country does not have) are listed, and
   * the rest still go in.
   */
  async apply(ctx: TenantContext, input: ApplyInput) {
    const a = await this.agreementOf(ctx.tenantId);
    const release = await this.dataSource.getRepository(FranchiseMenuReleaseEntity).findOne({ where: { tenantId: a.tenantId }, order: { version: 'DESC' } });
    if (!release) throw new NotFoundException('The head office has not sent a menu yet');
    if (release.version !== input.version) throw new ConflictException(`A newer menu (version ${release.version}) has arrived. Look at it first.`);
    const lock = `franchise-menu-apply:${ctx.tenantId}`;
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    const got = (await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [lock]))[0]?.ok;
    if (!got) {
      await runner.release();
      throw new ConflictException('The menu is already being taken in');
    }
    try {
      return await this.applyLocked(ctx, a, release, input);
    } finally {
      await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [lock]).catch(() => undefined);
      await runner.release();
    }
  }

  private async applyLocked(ctx: TenantContext, a: FranchiseAgreementEntity, release: FranchiseMenuReleaseEntity, input: ApplyInput) {
    const menu = release.menu;
    const links = await this.linksOf(ctx.tenantId);
    const linkRepo = this.dataSource.getRepository(FranchiseMenuLinkEntity);
    const link = async (kind: Kind, sourceRef: string, localId: string) => {
      const key = `${kind}:${sourceRef}`;
      if (links.get(key) === localId) return;
      const row = await linkRepo.findOneBy({ tenantId: ctx.tenantId, kind, sourceRef });
      if (row) await linkRepo.update({ id: row.id }, { localId });
      else await linkRepo.save(linkRepo.create({ tenantId: ctx.tenantId, kind, sourceRef, localId }));
      links.set(key, localId);
    };
    const result = { created: 0, updated: 0, archived: 0, skipped: [] as { name: string; reason: string }[] };
    const local = <T extends { id: string; archivedAt: Date | null }>(rows: T[]) => new Map(rows.filter((r) => !r.archivedAt).map((r) => [r.id, r]));

    // Categories.
    const myCats = local(await this.dataSource.getRepository(MenuCategoryEntity).findBy({ tenantId: ctx.tenantId }));
    for (const c of menu.categories) {
      const id = links.get(`CATEGORY:${c.ref}`);
      if (id && myCats.has(id)) await this.categories.update(ctx, id, { name: c.name, sortOrder: c.sortOrder, color: c.color });
      else await link('CATEGORY', c.ref, (await this.categories.create(ctx, { name: c.name, sortOrder: c.sortOrder, color: c.color })).id);
    }

    // Option groups and their choices; a choice keeps its local id, so old orders still point at it.
    const myGroups = local(await this.dataSource.getRepository(ModifierGroupEntity).findBy({ tenantId: ctx.tenantId }));
    for (const g of menu.groups) {
      const id = links.get(`GROUP:${g.ref}`);
      const existing = id && myGroups.has(id) ? id : null;
      const modifiers = g.modifiers.map((mod) => ({ ...(existing && links.get(`MODIFIER:${mod.ref}`) ? { id: links.get(`MODIFIER:${mod.ref}`)! } : {}), name: mod.name, priceMinor: mod.priceMinor, sortOrder: mod.sortOrder }));
      try {
        const dto = { name: g.name, minSelect: g.minSelect, maxSelect: g.maxSelect, modifiers };
        let view;
        try {
          view = existing ? await this.groups.update(ctx, existing, dto) : await this.groups.create(ctx, dto);
        } catch (e) {
          if (!existing) throw e;
          // A linked choice was removed locally: send the group again without the stale ids.
          view = await this.groups.update(ctx, existing, { ...dto, modifiers: dto.modifiers.map(({ name, priceMinor, sortOrder }) => ({ name, priceMinor, sortOrder })) });
        }
        await link('GROUP', g.ref, view.id);
        const pool = view.modifiers.filter((x) => !x.archivedAt);
        for (const mod of g.modifiers) {
          const mine = pool.find((x) => x.id === links.get(`MODIFIER:${mod.ref}`)) ?? pool.find((x) => x.name === mod.name.trim());
          if (mine) {
            pool.splice(pool.indexOf(mine), 1);
            await link('MODIFIER', mod.ref, mine.id);
          }
        }
      } catch (e) {
        result.skipped.push({ name: `Options: ${g.name}`, reason: (e as Error).message });
      }
    }

    // Items.
    const myProducts = local(await this.dataSource.getRepository(ProductEntity).findBy({ tenantId: ctx.tenantId }));
    const myVariants = await this.dataSource.getRepository(ProductVariantEntity).findBy({ tenantId: ctx.tenantId });
    for (const p of menu.products) {
      const categoryId = links.get(`CATEGORY:${p.categoryRef}`);
      if (!categoryId) {
        result.skipped.push({ name: p.name, reason: 'Its section was not sent' });
        continue;
      }
      const id = links.get(`PRODUCT:${p.ref}`);
      const existing = id ? myProducts.get(id) : undefined;
      const keepPrice = !!input.keepMyPrices && !!existing;
      const variants = p.variants.map((v) => {
        const mine = existing ? myVariants.find((x) => x.id === links.get(`VARIANT:${v.ref}`) && x.productId === existing.id && !x.archivedAt) : undefined;
        return { ...(mine ? { id: mine.id } : {}), name: v.name, priceMinor: keepPrice && mine ? mine.priceMinor : v.priceMinor, sortOrder: v.sortOrder, option1: v.option1, option2: v.option2 };
      });
      const groupIds = p.groupRefs.map((r) => links.get(`GROUP:${r}`)).filter((x): x is string => !!x);
      const fields = {
        categoryId,
        name: p.name,
        description: p.description,
        taxCategory: p.taxCategory as TaxCategory,
        priceMode: p.priceMode as PriceMode,
        unitCode: p.unitCode,
        sortOrder: p.sortOrder,
        kitchenStation: p.kitchenStation,
        option1Name: p.option1Name,
        option2Name: p.option2Name,
        variants,
        modifierGroupIds: groupIds,
      };
      try {
        const view = existing
          ? await this.products.update(ctx, existing.id, { ...fields, ...(keepPrice ? {} : { priceMinor: p.priceMinor }) })
          : await this.products.create(ctx, { ...fields, priceMinor: p.priceMinor });
        await link('PRODUCT', p.ref, view.id);
        const pool = view.variants.filter((v) => !v.archivedAt);
        for (const v of p.variants) {
          const mine = pool.find((x) => x.id === links.get(`VARIANT:${v.ref}`)) ?? pool.find((x) => x.name === v.name.trim());
          if (mine) {
            pool.splice(pool.indexOf(mine), 1);
            await link('VARIANT', v.ref, mine.id);
          }
        }
        if (existing) result.updated++;
        else result.created++;
      } catch (e) {
        result.skipped.push({ name: p.name, reason: (e as Error).message });
      }
    }

    // Items the head office took off its menu.
    if (input.removeDropped !== false) {
      const sent = new Set(menu.products.map((p) => p.ref));
      for (const [key, localId] of links) {
        if (!key.startsWith('PRODUCT:') || sent.has(key.slice(8)) || !myProducts.has(localId)) continue;
        await this.products.archive(ctx, localId);
        result.archived++;
      }
    }

    await this.dataSource.getRepository(FranchiseAgreementEntity).update({ id: a.id }, { menuVersion: release.version, menuAppliedAt: new Date() });
    await this.audit.record(ctx, { action: 'franchise.menu_applied', entityType: 'franchise_menu_release', entityId: release.id, detail: { version: release.version, ...result, skipped: result.skipped.length, keepMyPrices: !!input.keepMyPrices } });
    await this.audit.record({ ...ctx, tenantId: a.tenantId }, { action: 'franchise.menu_taken_in', entityType: 'franchise_agreement', entityId: a.id, detail: { version: release.version, franchiseeTenantId: ctx.tenantId } });
    return { version: release.version, ...result };
  }
}
