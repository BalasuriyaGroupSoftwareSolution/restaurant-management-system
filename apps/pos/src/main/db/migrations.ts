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
  {
    id: 3,
    name: 'orders-and-outbox',
    sql: `
      -- Orders taken on this till (Stage 6). Written in one transaction with
      -- their outbox entry, so an order is never saved without its sync record.
      CREATE TABLE orders (
        id                TEXT PRIMARY KEY,          -- UUIDv7, made on the till
        receipt_no        TEXT NOT NULL UNIQUE,      -- e.g. T1-000123 (a receipt, not a tax invoice number)
        status            TEXT NOT NULL,             -- OPEN, SENT_TO_KITCHEN, PAID, VOIDED
        channel           TEXT NOT NULL,             -- DINE_IN, TAKEAWAY, DELIVERY
        table_label       TEXT,
        guests            INTEGER,
        customer_name     TEXT,
        customer_phone    TEXT,
        delivery_address  TEXT,
        note              TEXT,
        order_discount    TEXT,                      -- JSON OrderDiscount or NULL
        net_minor         INTEGER NOT NULL,
        tax_minor         INTEGER NOT NULL,
        total_minor       INTEGER NOT NULL,
        discount_minor    INTEGER NOT NULL,
        tax_breakdown     TEXT NOT NULL,             -- JSON
        pack_version      TEXT NOT NULL,
        business_date     TEXT NOT NULL,             -- YYYY-MM-DD in the tenant's time zone
        opened_by         TEXT NOT NULL,
        opened_at         TEXT NOT NULL,
        updated_at        TEXT NOT NULL,
        version           INTEGER NOT NULL,
        voided_by         TEXT,
        void_reason       TEXT
      );
      CREATE INDEX idx_orders_status ON orders(status);

      CREATE TABLE order_lines (
        id                  TEXT PRIMARY KEY,
        order_id            TEXT NOT NULL REFERENCES orders(id),
        position            INTEGER NOT NULL,
        product_id          TEXT NOT NULL,
        variant_id          TEXT,
        name                TEXT NOT NULL,           -- copied when sold: later menu changes never alter the order
        variant_name        TEXT,
        modifiers           TEXT NOT NULL,           -- JSON [{id, name, priceMinor}]
        quantity            INTEGER NOT NULL,
        unit_price_minor    INTEGER NOT NULL,        -- size + modifiers, as sold
        price_mode          TEXT NOT NULL,
        tax_category        TEXT NOT NULL,
        unit_code           TEXT NOT NULL,
        kitchen_station     TEXT,
        note                TEXT,
        line_discount_minor INTEGER NOT NULL DEFAULT 0,
        tax_minor           INTEGER NOT NULL DEFAULT 0,
        total_minor         INTEGER NOT NULL DEFAULT 0,
        sent_at             TEXT,
        voided_at           TEXT,
        voided_by           TEXT,
        void_reason         TEXT
      );
      CREATE INDEX idx_order_lines_order ON order_lines(order_id);

      -- Changes waiting to be sent to the cloud (pushed in Stage 7). Never deleted
      -- before the cloud confirms them.
      CREATE TABLE outbox (
        seq              INTEGER PRIMARY KEY AUTOINCREMENT,
        idempotency_key  TEXT NOT NULL UNIQUE,
        type             TEXT NOT NULL,
        aggregate_id     TEXT NOT NULL,
        payload          TEXT NOT NULL,
        status           TEXT NOT NULL DEFAULT 'PENDING',
        attempts         INTEGER NOT NULL DEFAULT 0,
        last_error       TEXT,
        next_attempt_at  TEXT,
        created_at       TEXT NOT NULL,
        synced_at        TEXT
      );
      CREATE INDEX idx_outbox_status ON outbox(status, seq);
    `,
  },
];
