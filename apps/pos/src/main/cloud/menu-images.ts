import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MENU_IMAGE_FILE, MenuEntity, menuImageFile, type ProductRow } from '@dineflow/shared-types';
import type { PosDatabase } from '../db/database.js';

/**
 * Keeps a copy of every menu photo on this PC, so the till shows photos with
 * no internet. Photos are fetched by the main process (the screens never
 * call the internet) after each menu pull, and shown to the screens through
 * the dfimg:// scheme (main.ts). A photo's file name never changes its
 * content, so a file on disk is never stale; photos no item uses are deleted.
 */

/** The scheme the screens use: dfimg://menu/<file>. */
export const MENU_IMAGE_SCHEME = 'dfimg';
const MAX_BYTES = 6 * 1024 * 1024;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export class MenuImageCache {
  private running: Promise<void> | null = null;

  constructor(
    readonly dir: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  /** The photo files the current menu uses, read from the local database. */
  static wanted(db: PosDatabase): Map<string, string> {
    const rows = db.prepare('SELECT data FROM menu_row WHERE entity = ?').all(MenuEntity.PRODUCT) as { data: string }[];
    const files = new Map<string, string>();
    for (const r of rows) {
      const row = JSON.parse(r.data) as ProductRow;
      const file = row.archivedAt ? null : menuImageFile(row.imagePath);
      if (file && row.imagePath) files.set(file, row.imagePath);
    }
    return files;
  }

  /**
   * Downloads the photos this till does not have yet and deletes the ones no
   * item uses. One run at a time; a photo that fails is tried again next pull.
   */
  sync(db: PosDatabase, apiUrl: string): Promise<void> {
    this.running ??= this.run(MenuImageCache.wanted(db), apiUrl).finally(() => (this.running = null));
    return this.running;
  }

  private async run(wanted: Map<string, string>, apiUrl: string): Promise<void> {
    for (const [file, path] of wanted) {
      const target = join(this.dir, file);
      if (existsSync(target)) continue;
      try {
        const response = await this.fetchImpl(`${apiUrl}${path}`, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) continue;
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length === 0 || body.length > MAX_BYTES) continue;
        // Write then rename, so a half-written file is never shown.
        writeFileSync(`${target}.part`, body);
        renameSync(`${target}.part`, target);
      } catch {
        // Offline or the cloud is busy: try again after the next menu pull.
      }
    }
    for (const name of readdirSync(this.dir)) {
      if (!wanted.has(name)) {
        try {
          unlinkSync(join(this.dir, name));
        } catch {
          // In use or already gone.
        }
      }
    }
  }

  /** The photo to show for dfimg://menu/<file>, or null (the screen then shows the coloured tile). */
  read(file: string): { body: Buffer; contentType: string } | null {
    if (!MENU_IMAGE_FILE.test(file)) return null;
    const path = join(this.dir, file);
    if (!existsSync(path)) return null;
    return { body: readFileSync(path), contentType: TYPES[file.split('.').pop()!]! };
  }
}

let shared: MenuImageCache | null = null;

/** Called once by main.ts with the folder for photos. Tests leave it unset, and then nothing is downloaded. */
export function useMenuImageCache(cache: MenuImageCache | null): void {
  shared = cache;
}

export function menuImageCache(): MenuImageCache | null {
  return shared;
}
