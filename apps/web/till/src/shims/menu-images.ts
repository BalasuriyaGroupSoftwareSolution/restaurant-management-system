import { MENU_IMAGE_FILE, MenuEntity, menuImageFile, type ProductRow } from '@dineflow/shared-types';
import type { PosDatabase } from '../../../../pos/src/main/db/database';

/** Menu photos on a tablet: kept in the browser's cache, shown by the service worker at /till/photo/<file>. */
export const MENU_IMAGE_SCHEME = 'dfimg';
export const PHOTO_CACHE = 'dineflow-till-photos';
export const PHOTO_PATH = '/till/photo/';

export class MenuImageCache {
  private running: Promise<void> | null = null;

  sync(db: PosDatabase, apiUrl: string): Promise<void> {
    this.running ??= this.run(this.wanted(db), apiUrl)
      .catch(() => undefined) // photos are extra: the coloured tile shows until the next menu pull
      .finally(() => (this.running = null));
    return this.running;
  }

  private wanted(db: PosDatabase): Map<string, string> {
    const rows = db.prepare('SELECT data FROM menu_row WHERE entity = ?').all(MenuEntity.PRODUCT) as { data: string }[];
    const files = new Map<string, string>();
    for (const r of rows) {
      const row = JSON.parse(r.data) as ProductRow;
      const file = row.archivedAt ? null : menuImageFile(row.imagePath);
      if (file && row.imagePath && MENU_IMAGE_FILE.test(file)) files.set(`${PHOTO_PATH}${file}`, row.imagePath);
    }
    return files;
  }

  private async run(wanted: Map<string, string>, apiUrl: string): Promise<void> {
    const cache = await caches.open(PHOTO_CACHE);
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    for (const [key, path] of wanted) {
      if (have.has(key)) continue;
      try {
        const response = await fetch(`${apiUrl}${path}`, { signal: AbortSignal.timeout(20_000), credentials: 'omit' });
        if (response.ok) await cache.put(key, response);
      } catch {
        // Offline or the cloud is busy: try again after the next menu pull.
      }
    }
    for (const key of have) if (!wanted.has(key)) await cache.delete(key);
  }
}

let shared: MenuImageCache | null = null;
export function setMenuImageCache(cache: MenuImageCache | null): void {
  shared = cache;
}
export const menuImageCache = (): MenuImageCache | null => shared;
