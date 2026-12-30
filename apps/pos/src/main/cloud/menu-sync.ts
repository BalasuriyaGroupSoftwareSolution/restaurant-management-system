import {
  MenuEntity,
  PRODUCT_ITSELF,
  resolveBranchMenu,
  type BranchMenu,
  type MenuRows,
  type SyncPullResponse,
} from '@dineflow/shared-types';
import { getMeta, setMeta, type PosDatabase } from '../db/database.js';
import type { CloudClient, DeviceCredentials } from './cloud-client.js';
import { menuImageCache } from './menu-images.js';

export type MenuSettings = SyncPullResponse['settings'];

/** Stops a runaway loop if the cloud kept saying hasMore. */
const MAX_PAGES = 200;

/**
 * Keeps the till's copy of the menu up to date. Each page and its cursor are
 * saved in one transaction, so a crash or a cable pulled mid-pull never
 * leaves the menu half-updated or the cursor ahead of the data.
 */
export class MenuSync {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
  ) {}

  async pull(creds: DeviceCredentials, now: Date): Promise<{ changes: number }> {
    let total = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const response = await this.cloud.pullMenu(creds, getMeta(this.db, 'menu_cursor'));
      this.db.transaction(() => {
        const upsert = this.db.prepare(
          'INSERT INTO menu_row (entity, id, data) VALUES (?, ?, ?) ON CONFLICT(entity, id) DO UPDATE SET data = excluded.data',
        );
        for (const change of response.changes) upsert.run(change.entity, change.row.id, JSON.stringify(change.row));
        setMeta(this.db, 'menu_cursor', response.cursor);
        setMeta(this.db, 'menu_settings', JSON.stringify(response.settings));
        if (!response.hasMore) setMeta(this.db, 'menu_pulled_at', now.toISOString());
      })();
      total += response.changes.length;
      if (!response.hasMore) {
        // Fetch new menu photos in the background: the menu is usable straight away, photos follow.
        void menuImageCache()?.sync(this.db, creds.apiUrl);
        return { changes: total };
      }
    }
    throw new Error('The menu feed did not finish');
  }

  settings(): MenuSettings | null {
    const raw = getMeta(this.db, 'menu_settings');
    return raw ? (JSON.parse(raw) as MenuSettings) : null;
  }

  pulledAt(): string | null {
    return getMeta(this.db, 'menu_pulled_at');
  }

  /** The menu this branch sells, read only from the local database. Works with no network. */
  menu(branchId: string, withSoldOut = false): BranchMenu | null {
    const settings = this.settings();
    if (!settings || !this.pulledAt()) return null;
    const rows = this.db.prepare('SELECT entity, data FROM menu_row').all() as { entity: string; data: string }[];
    const all: MenuRows = { categories: [], products: [], variants: [], modifierGroups: [], modifiers: [], branchProducts: [] };
    for (const r of rows) {
      const row = JSON.parse(r.data);
      switch (r.entity) {
        case MenuEntity.CATEGORY:
          all.categories.push(row);
          break;
        case MenuEntity.PRODUCT:
          all.products.push(row);
          break;
        case MenuEntity.VARIANT:
          all.variants.push(row);
          break;
        case MenuEntity.MODIFIER_GROUP:
          all.modifierGroups.push(row);
          break;
        case MenuEntity.MODIFIER:
          all.modifiers.push(row);
          break;
        case MenuEntity.BRANCH_PRODUCT:
          all.branchProducts.push(row);
          break;
      }
    }
    if (withSoldOut) all.branchProducts = all.branchProducts.map((o) => (o.variantKey === PRODUCT_ITSELF ? { ...o, available: true } : o));
    return resolveBranchMenu(all, branchId, settings.currencyCode);
  }
}
