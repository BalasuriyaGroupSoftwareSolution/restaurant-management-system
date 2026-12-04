/**
 * POS database migrations, oldest first. Never edit a migration that has
 * shipped: add a new one. Each runs once, inside a transaction.
 */
export interface PosMigration {
  id: number;
  name: string;
  sql: string;
}

export const POS_MIGRATIONS: readonly PosMigration[] = [
  {
    id: 1,
    name: 'initial',
    sql: `
      -- Small settings and flags (paired terminal, last check-in, resync needed...).
      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- Staff who may sign in on this till, copied from the cloud.
      CREATE TABLE staff (
        id            TEXT PRIMARY KEY,
        display_name  TEXT NOT NULL,
        role          TEXT NOT NULL,
        pin_hash      TEXT,
        pin_updated_at TEXT
      );

      -- Every role's permissions, copied from the cloud.
      CREATE TABLE role_permissions (
        role                  TEXT PRIMARY KEY,
        permissions           TEXT NOT NULL, -- JSON array
        max_discount_percent  INTEGER NOT NULL,
        version               INTEGER NOT NULL
      );

      -- Wrong PIN tries, kept across restarts so a restart does not reset the lockout.
      CREATE TABLE pin_lockout (
        staff_id       TEXT PRIMARY KEY,
        failed_count   INTEGER NOT NULL DEFAULT 0,
        lock_count     INTEGER NOT NULL DEFAULT 0,
        locked_until   TEXT
      );

      -- Who did what on this till. Never deleted on the till; uploaded by sync (Stage 7).
      CREATE TABLE audit_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        at         TEXT NOT NULL,
        staff_id   TEXT,
        action     TEXT NOT NULL,
        detail     TEXT
      );
    `,
  },
  {
    id: 2,
    name: 'menu-cache',
    sql: `
      -- The menu as last pulled from the cloud (Stage 5). One row per cloud row,
      -- stored whole as JSON: the menu is small and the shapes are shared with the API.
      CREATE TABLE menu_row (
        entity  TEXT NOT NULL,
        id      TEXT NOT NULL,
        data    TEXT NOT NULL,
        PRIMARY KEY (entity, id)
      );
    `,
  },
];
