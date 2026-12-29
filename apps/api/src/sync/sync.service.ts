import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { MenuEntity, type MenuChange, type SyncPullResponse } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import {
  BranchProductEntity,
  MenuCategoryEntity,
  ModifierEntity,
  ModifierGroupEntity,
  ProductEntity,
  ProductModifierGroupEntity,
  ProductVariantEntity,
} from '../catalog/entities/index.js';
import {
  toBranchProductRow,
  toCategoryRow,
  toModifierGroupRow,
  toModifierRow,
  toProductRow,
  toVariantRow,
} from '../catalog/menu-rows.js';
import { TAX_PACKS } from '../catalog/tax/tax-pack.service.js';
import { decodeCursor, encodeCursor, type SyncCursor } from './sync-cursor.js';

export const MAX_PULL_LIMIT = 1000;

interface ChangedRow {
  entity: MenuEntity;
  id: string;
  txid: string;
}

/**
 * The menu feed for paired tills: every catalog row that changed since the
 * till's cursor, oldest first, scoped to the till's tenant (and its branch for
 * branch prices). Rows are never deleted (archived instead), so a till that
 * was offline for a week still learns that an item went away.
 */
@Injectable()
export class SyncService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TenantEntity) private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(BranchEntity) private readonly branches: Repository<BranchEntity>,
  ) {}

  async pull(terminal: TerminalEntity, rawCursor: string | undefined, limit: number): Promise<SyncPullResponse> {
    const cursor = decodeCursor(rawCursor);
    const hi = cursor.hi ?? (await this.safeUpperBound());
    const rows: ChangedRow[] = await this.dataSource.query(
      `SELECT * FROM (
         SELECT '${MenuEntity.CATEGORY}' AS entity, id, "syncTxid"::text AS txid FROM menu_category WHERE "tenantId" = $1
         UNION ALL SELECT '${MenuEntity.PRODUCT}', id, "syncTxid"::text FROM product WHERE "tenantId" = $1
         UNION ALL SELECT '${MenuEntity.VARIANT}', id, "syncTxid"::text FROM product_variant WHERE "tenantId" = $1
         UNION ALL SELECT '${MenuEntity.MODIFIER_GROUP}', id, "syncTxid"::text FROM modifier_group WHERE "tenantId" = $1
         UNION ALL SELECT '${MenuEntity.MODIFIER}', id, "syncTxid"::text FROM modifier WHERE "tenantId" = $1
         UNION ALL SELECT '${MenuEntity.BRANCH_PRODUCT}', id, "syncTxid"::text FROM branch_product WHERE "tenantId" = $1 AND "branchId" = $2
       ) changed
       WHERE txid::bigint >= $3::bigint AND txid::bigint < $4::bigint
         AND (txid::bigint, entity, id) > ($5::bigint, $6::text, $7::text)
       ORDER BY txid::bigint, entity, id
       LIMIT $8`,
      [terminal.tenantId, terminal.branchId, cursor.lo, hi, cursor.t, cursor.e, cursor.i, limit],
    );

    const changes = await this.load(terminal.tenantId, rows);
    const last = rows.at(-1);
    const hasMore = rows.length === limit;
    const next: SyncCursor = hasMore
      ? { v: 1, lo: cursor.lo, hi, t: last!.txid, e: last!.entity, i: last!.id }
      : { v: 1, lo: hi, hi: null, t: '0', e: '', i: '' };

    const tenant = await this.tenants.findOneByOrFail({ id: terminal.tenantId });
    const branch = await this.branches.findOneByOrFail({ id: terminal.branchId, tenantId: terminal.tenantId });
    return {
      changes,
      cursor: encodeCursor(next),
      hasMore,
      settings: {
        currencyCode: tenant.currencyCode,
        countryCode: tenant.countryCode,
        timeZone: tenant.timeZone,
        taxPackVersion: TAX_PACKS.get(tenant.countryCode)?.version ?? 'none',
        receiptHeader: { businessName: tenant.name, branchName: branch.name, address: branch.address, phone: branch.phone },
        serviceCharge: { basisPoints: branch.serviceChargeBp, channels: branch.serviceChargeChannels },
      },
      serverTime: new Date().toISOString(),
    };
  }

  /**
   * The oldest transaction still running. Every row written by an older
   * transaction is already committed (or rolled back), so nothing below this
   * can appear later: reading up to it never skips a change.
   */
  private async safeUpperBound(): Promise<string> {
    const [row] = await this.dataSource.query(`SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin`);
    return row.xmin as string;
  }

  private async load(tenantId: string, rows: ChangedRow[]): Promise<MenuChange[]> {
    const ids = (entity: MenuEntity) => rows.filter((r) => r.entity === entity).map((r) => r.id);
    const m = this.dataSource.manager;
    const find = <T extends object>(cls: new () => T, list: string[]) =>
      list.length ? m.find(cls, { where: { tenantId, id: In(list) } as never }) : Promise.resolve([] as T[]);
    const productIds = ids(MenuEntity.PRODUCT);
    const [categories, products, links, variants, groups, modifiers, overrides] = await Promise.all([
      find(MenuCategoryEntity, ids(MenuEntity.CATEGORY)),
      find(ProductEntity, productIds),
      productIds.length
        ? m.find(ProductModifierGroupEntity, { where: { tenantId, productId: In(productIds) } })
        : Promise.resolve([]),
      find(ProductVariantEntity, ids(MenuEntity.VARIANT)),
      find(ModifierGroupEntity, ids(MenuEntity.MODIFIER_GROUP)),
      find(ModifierEntity, ids(MenuEntity.MODIFIER)),
      find(BranchProductEntity, ids(MenuEntity.BRANCH_PRODUCT)),
    ]);
    const byKey = new Map<string, MenuChange>();
    for (const c of categories) byKey.set(`${MenuEntity.CATEGORY}/${c.id}`, { entity: MenuEntity.CATEGORY, row: toCategoryRow(c) });
    for (const p of products) byKey.set(`${MenuEntity.PRODUCT}/${p.id}`, { entity: MenuEntity.PRODUCT, row: toProductRow(p, links) });
    for (const v of variants) byKey.set(`${MenuEntity.VARIANT}/${v.id}`, { entity: MenuEntity.VARIANT, row: toVariantRow(v) });
    for (const g of groups) byKey.set(`${MenuEntity.MODIFIER_GROUP}/${g.id}`, { entity: MenuEntity.MODIFIER_GROUP, row: toModifierGroupRow(g) });
    for (const x of modifiers) byKey.set(`${MenuEntity.MODIFIER}/${x.id}`, { entity: MenuEntity.MODIFIER, row: toModifierRow(x) });
    for (const o of overrides) byKey.set(`${MenuEntity.BRANCH_PRODUCT}/${o.id}`, { entity: MenuEntity.BRANCH_PRODUCT, row: toBranchProductRow(o) });
    // Keep the feed order. A row changed again since the window was read is sent with its newest state; that is fine.
    return rows.map((r) => byKey.get(`${r.entity}/${r.id}`)).filter((c): c is MenuChange => c !== undefined);
  }
}
