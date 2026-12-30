import type { Database as Sqlite, PreparedStatement, SAHPoolUtil, Sqlite3Static } from '@sqlite.org/sqlite-wasm';

/**
 * The till's code (apps/pos) uses better-sqlite3. In the browser this class
 * gives it the same calls on top of SQLite WebAssembly, saved in the
 * browser's private file system (OPFS). Only what the till uses is here.
 */

/** Where database files live. In a tablet: OPFS. In tests: memory. */
export interface FileStore {
  sqlite3: Sqlite3Static;
  open(name: string): Sqlite;
  names(): string[];
  read(name: string): Uint8Array;
  write(name: string, bytes: Uint8Array): void;
  remove(name: string): void;
  /** Name SQLite itself uses for a file here (for VACUUM INTO). */
  uri(name: string): string;
}

let store: FileStore | null = null;

export function setFileStore(s: FileStore): void {
  store = s;
}

export function fileStore(): FileStore {
  if (!store) throw new Error('The till storage is not open yet');
  return store;
}

/** OPFS file names: always absolute, no folders to create. */
const clean = (name: string) => `/${name.replace(/\\/g, '/').replace(/^\/+/, '')}`;

export function opfsStore(sqlite3: Sqlite3Static, pool: SAHPoolUtil): FileStore {
  return {
    sqlite3,
    open: (name) => new pool.OpfsSAHPoolDb(clean(name)),
    names: () => pool.getFileNames(),
    read: (name) => pool.exportFile(clean(name)),
    write: (name, bytes) => void pool.importDb(clean(name), bytes),
    remove: (name) => void pool.unlink(clean(name)),
    uri: (name) => `file:${clean(name)}?vfs=${pool.vfsName}`,
  };
}

type Param = string | number | bigint | null | Uint8Array;
type Row = Record<string, unknown>;

class Statement {
  constructor(
    private readonly db: Database,
    private readonly sql: string,
  ) {}

  private use<T>(params: unknown[], work: (stmt: PreparedStatement) => T): T {
    const stmt = this.db.statement(this.sql);
    try {
      params.forEach((p, i) => {
        // better-sqlite3 refuses these too; saving them as NULL would hide a bug.
        if (p === undefined || typeof p === 'boolean') throw new TypeError(`SQLite cannot save ${String(p)}`);
        stmt.bind(i + 1, p as Param);
      });
      return work(stmt);
    } finally {
      stmt.reset(true);
    }
  }

  get(...params: unknown[]): unknown {
    return this.use(params, (s) => (s.step() ? (s.get({}) as Row) : undefined));
  }

  all(...params: unknown[]): unknown[] {
    return this.use(params, (s) => {
      const rows: Row[] = [];
      while (s.step()) rows.push(s.get({}) as Row);
      return rows;
    });
  }

  run(...params: unknown[]): { changes: number; lastInsertRowid: number } {
    return this.use(params, (s) => {
      while (s.step());
      const { capi } = fileStore().sqlite3;
      return { changes: capi.sqlite3_changes(this.db.raw), lastInsertRowid: Number(capi.sqlite3_last_insert_rowid(this.db.raw)) };
    });
  }
}

export default class Database {
  readonly raw: Sqlite;
  /** Compiled once and used again: the till prepares the same statements over and over. */
  private readonly statements = new Map<string, PreparedStatement>();
  private depth = 0;

  constructor(readonly name: string) {
    this.raw = fileStore().open(name);
  }

  statement(sql: string): PreparedStatement {
    let stmt = this.statements.get(sql);
    if (!stmt) {
      stmt = this.raw.prepare(sql);
      this.statements.set(sql, stmt);
    }
    return stmt;
  }

  prepare(sql: string): Statement {
    this.statement(sql); // a bad statement fails here, as in better-sqlite3
    return new Statement(this, sql);
  }

  exec(sql: string): this {
    const vacuum = /^VACUUM INTO '(.+)'$/.exec(sql);
    if (vacuum) this.raw.exec(`VACUUM INTO '${fileStore().uri(vacuum[1]!)}'`);
    else this.raw.exec(sql);
    return this;
  }

  pragma(text: string): void {
    // SQLCipher does not exist in the browser (the browser keeps this storage to this site only),
    // and OPFS does not do WAL; its default journal is as safe.
    if (/^(cipher|legacy|key|journal_mode)\s*=/.test(text)) return;
    this.raw.exec(`PRAGMA ${text}`);
  }

  /** Like better-sqlite3: a transaction inside a transaction becomes a savepoint. */
  transaction<A extends unknown[], R>(work: (...args: A) => R): (...args: A) => R {
    return (...args) => {
      const point = this.depth === 0 ? null : `df_${this.depth}`;
      this.raw.exec(point ? `SAVEPOINT ${point}` : 'BEGIN');
      this.depth++;
      try {
        const result = work(...args);
        this.raw.exec(point ? `RELEASE ${point}` : 'COMMIT');
        return result;
      } catch (error) {
        this.raw.exec(point ? `ROLLBACK TO ${point}; RELEASE ${point}` : 'ROLLBACK');
        throw error;
      } finally {
        this.depth--;
      }
    };
  }

  close(): void {
    for (const s of this.statements.values()) s.finalize();
    this.statements.clear();
    this.raw.close();
  }
}
