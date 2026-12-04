import { existsSync, mkdirSync, readdirSync, statSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { BackupInfo } from '../../shared/ipc-contract.js';
import type { PosDatabase } from '../db/database.js';

/** Backups kept on the till; older ones are removed. */
export const BACKUPS_TO_KEEP = 14;

const NAME = /^pos-backup-(\d{8}T\d{6}Z)\.db$/;

/**
 * Copies of the till's database, still encrypted with the same key (VACUUM
 * INTO keeps the encryption). A copy taken to another PC is unreadable there,
 * like the database itself.
 */
export class BackupService {
  constructor(
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  backup(db: PosDatabase): BackupInfo {
    mkdirSync(this.dir, { recursive: true });
    // Never overwrite an existing backup: if one was made this second, use the next free second.
    let at = this.now().getTime();
    let file: string;
    do {
      const stamp = new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      file = join(this.dir, `pos-backup-${stamp}.db`);
      at += 1000;
    } while (existsSync(file));
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    this.prune();
    return this.info(file);
  }

  list(): BackupInfo[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((f) => NAME.test(f))
      .sort()
      .reverse()
      .map((f) => this.info(join(this.dir, f)));
  }

  /** Only a file name from list(): never a path from the screens. */
  resolve(name: string): string {
    const file = basename(name);
    if (!NAME.test(file) || file !== name) throw new Error('Unknown backup');
    const path = join(this.dir, file);
    if (!existsSync(path)) throw new Error('Unknown backup');
    return path;
  }

  private prune(): void {
    const all = this.list();
    for (const old of all.slice(BACKUPS_TO_KEEP)) rmSync(join(this.dir, old.file), { force: true });
  }

  private info(path: string): BackupInfo {
    const name = basename(path);
    const stamp = NAME.exec(name)?.[1] ?? '';
    const iso = stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');
    return { file: name, createdAt: iso, bytes: statSync(path).size };
  }
}
