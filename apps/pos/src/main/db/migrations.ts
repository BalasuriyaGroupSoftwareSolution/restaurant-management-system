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
  {
    id: 4,
    name: 'payments-and-shifts',
    sql: `
      -- A shift is one cash drawer session: opened with a float, closed with a count.
      CREATE TABLE shifts (
        id                   TEXT PRIMARY KEY,         -- UUIDv7
        status               TEXT NOT NULL,            -- OPEN, CLOSED
        business_date        TEXT NOT NULL,
        opened_by            TEXT NOT NULL,
        opened_at            TEXT NOT NULL,
        opening_float_minor  INTEGER NOT NULL,
        closed_by            TEXT,
        closed_at            TEXT,
        counted_cash_minor   INTEGER,
        expected_cash_minor  INTEGER,
        variance_minor       INTEGER,
        close_note           TEXT,
        totals               TEXT,                     -- JSON ShiftTotals, fixed when the shift closes
        version              INTEGER NOT NULL DEFAULT 0
      );
      -- Only one open shift per till.
      CREATE UNIQUE INDEX one_open_shift ON shifts(status) WHERE status = 'OPEN';

      CREATE TABLE cash_movements (
        id            TEXT PRIMARY KEY,
        shift_id      TEXT NOT NULL REFERENCES shifts(id),
        type          TEXT NOT NULL,                   -- PAY_IN, PAY_OUT, NO_SALE
        amount_minor  INTEGER NOT NULL,
        reason        TEXT NOT NULL,
        by_staff      TEXT NOT NULL,
        at            TEXT NOT NULL
      );

      -- Payments and refunds. Never updated after APPROVED or DECLINED; a refund is a new row with a negative amount.
      CREATE TABLE payments (
        id              TEXT PRIMARY KEY,
        order_id        TEXT NOT NULL REFERENCES orders(id),
        shift_id        TEXT NOT NULL REFERENCES shifts(id),
        method          TEXT NOT NULL,                 -- CASH, CARD_TERMINAL, CARD_INTEGRATED
        status          TEXT NOT NULL,                 -- PENDING, APPROVED, DECLINED
        amount_minor    INTEGER NOT NULL,
        tendered_minor  INTEGER,
        change_minor    INTEGER NOT NULL DEFAULT 0,
        reference       TEXT,
        card_last4      TEXT,
        taken_by        TEXT NOT NULL,
        taken_at        TEXT NOT NULL,
        refund_of       TEXT REFERENCES payments(id)
      );
      CREATE INDEX idx_payments_order ON payments(order_id);
      CREATE INDEX idx_payments_shift ON payments(shift_id);

      ALTER TABLE orders ADD COLUMN paid_at TEXT;
      ALTER TABLE orders ADD COLUMN shift_id TEXT;
      ALTER TABLE orders ADD COLUMN print_count INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 5,
    name: 'kitchen-tickets',
    sql: `
      -- What the kitchen is asked to make (Stage 9). One ticket per kitchen station each
      -- time an order is sent; a CANCEL ticket when a sent item is voided.
      CREATE TABLE kitchen_tickets (
        id           TEXT PRIMARY KEY,
        order_id     TEXT NOT NULL REFERENCES orders(id),
        station      TEXT NOT NULL,               -- product's kitchen station, or MAIN
        number       INTEGER NOT NULL,            -- short ticket number the cooks call out, per trading day
        kind         TEXT NOT NULL,               -- NEW, CANCEL
        status       TEXT NOT NULL,               -- NEW, PREPARING, READY, DONE
        line_ids     TEXT NOT NULL,               -- JSON array of order line ids
        created_at   TEXT NOT NULL,
        started_at   TEXT,
        ready_at     TEXT,
        done_at      TEXT,
        print_count  INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_tickets_active ON kitchen_tickets(status, created_at);
      CREATE INDEX idx_tickets_order ON kitchen_tickets(order_id);
    `,
  },
  {
    id: 6,
    name: 'invoice-requests',
    sql: `
      -- A customer's request for a VAT tax invoice (Stage 10), as JSON. Saved with the order and
      -- sent to the cloud with it; the till never issues the invoice itself.
      ALTER TABLE orders ADD COLUMN invoice_request TEXT;

      -- Documents the cloud issued for this till's sales, kept so they can be reprinted offline.
      -- Exactly as the cloud sent them; never changed here.
      CREATE TABLE tax_documents (
        id               TEXT PRIMARY KEY,
        order_id         TEXT NOT NULL REFERENCES orders(id),
        type             TEXT NOT NULL,             -- TAX_INVOICE, CREDIT_NOTE, COMMERCIAL_INVOICE
        document_number  TEXT NOT NULL,
        body             TEXT NOT NULL,             -- the document as JSON
        fetched_at       TEXT NOT NULL,
        print_count      INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_tax_documents_order ON tax_documents(order_id);
    `,
  },
  {
    id: 7,
    name: 'customer-directory',
    sql: `
      CREATE TABLE customer_cache (
        tenant_id        TEXT NOT NULL,
        id               TEXT NOT NULL,
        name             TEXT NOT NULL,
        phone            TEXT NOT NULL,
        phone_normalized TEXT NOT NULL,
        delivery_address TEXT,
        updated_at       TEXT NOT NULL,
        dirty            INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tenant_id, id),
        UNIQUE (tenant_id, phone_normalized)
      );
      CREATE INDEX idx_customer_cache_search ON customer_cache(tenant_id, phone_normalized, name);
    `,
  },
  {
    id: 8,
    name: 'customer-profiles',
    sql: `
      -- Customer intelligence: the customer number, e-mail, status and offers
      -- consent from the cloud, and the saved customer an order is for.
      ALTER TABLE customer_cache ADD COLUMN code TEXT;
      ALTER TABLE customer_cache ADD COLUMN email TEXT;
      ALTER TABLE customer_cache ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';
      ALTER TABLE customer_cache ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN customer_id TEXT;
      CREATE INDEX idx_orders_customer ON orders(customer_id);
    `,
  },
  {
    id: 9,
    name: 'promotions',
    sql: `
      -- Smart promotions: the approved promotions this till may apply, the free
      -- items it added, the promotion part of each discount, and what applied.
      CREATE TABLE promotion_cache (
        id      TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        data    TEXT NOT NULL
      );
      ALTER TABLE order_lines ADD COLUMN reward_of TEXT;
      ALTER TABLE order_lines ADD COLUMN promo_discount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN promotions TEXT;
      ALTER TABLE orders ADD COLUMN coupon_codes TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE orders ADD COLUMN excluded_promotions TEXT NOT NULL DEFAULT '[]';
      -- The customer's paid orders as the cloud last told this till (first-purchase offers).
      ALTER TABLE customer_cache ADD COLUMN paid_orders INTEGER;
      ALTER TABLE customer_cache ADD COLUMN segments TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    id: 10,
    name: 'loyalty-and-coupons',
    sql: `
      -- Loyalty points: the customer's balance as the cloud last sent it (null:
      -- not a member) and when, and the points used on an order.
      ALTER TABLE customer_cache ADD COLUMN loyalty_points INTEGER;
      ALTER TABLE customer_cache ADD COLUMN loyalty_tier TEXT;
      ALTER TABLE customer_cache ADD COLUMN loyalty_pulled_at TEXT;
      ALTER TABLE orders ADD COLUMN loyalty TEXT;
    `,
  },
  {
    id: 11,
    name: 'vouchers',
    sql: `
      -- Vouchers this till may accept offline. Codes are never stored: only
      -- their keyed hash, so a copied till database gives no usable codes.
      CREATE TABLE voucher_cache (
        code_hash   TEXT PRIMARY KEY,
        id          TEXT NOT NULL,
        campaign_id TEXT NOT NULL,
        data        TEXT NOT NULL
      );
      CREATE TABLE voucher_campaign_cache (
        id   TEXT PRIMARY KEY,
        data TEXT NOT NULL
      );
      -- What this till took from each voucher since the cloud last confirmed
      -- it (offline limits and balances count these).
      CREATE TABLE voucher_local_use (
        payment_id   TEXT PRIMARY KEY,
        voucher_id   TEXT NOT NULL,
        order_id     TEXT NOT NULL,
        amount_minor INTEGER NOT NULL,
        created_at   TEXT NOT NULL
      );
      CREATE INDEX idx_voucher_local_use_voucher ON voucher_local_use(voucher_id);
      CREATE INDEX idx_voucher_local_use_order ON voucher_local_use(order_id);
      -- Vouchers used on the order (OrderVoucherUse[] as JSON).
      ALTER TABLE orders ADD COLUMN vouchers TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    id: 12,
    name: 'voucher-sales',
    sql: `
      -- Gift vouchers sold on this till. The Cloud makes the code (always
      -- online). PENDING: sent, answer not seen yet (safe to send again with
      -- the same id); SOLD; VOIDED: taken back; ABANDONED: the cashier gave
      -- up on a PENDING one, so the Cloud is told to take it back if it got it.
      -- The money is owed to the customer, never a sale; cash sold here is
      -- counted in the shift's expected cash.
      CREATE TABLE voucher_sales (
        id             TEXT PRIMARY KEY,
        shift_id       TEXT NOT NULL,
        campaign_id    TEXT NOT NULL,
        campaign_name  TEXT NOT NULL,
        amount_minor   INTEGER NOT NULL,
        method         TEXT NOT NULL CHECK (method IN ('CASH', 'CARD')),
        status         TEXT NOT NULL CHECK (status IN ('PENDING', 'SOLD', 'VOIDED', 'ABANDONED')),
        voucher_id     TEXT,
        code_last4     TEXT,
        expires_on     TEXT,
        sold_by        TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        voided_at      TEXT,
        void_reason    TEXT,
        cloud_cleared  INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_voucher_sales_shift ON voucher_sales(shift_id, status);
    `,
  },
  {
    id: 13,
    name: 'attendance',
    sql: `
      -- Clock in and out on this till (works offline). Each change goes to
      -- the outbox as attendance.updated with a rising version; a manager's
      -- correction in the dashboard wins over the till.
      CREATE TABLE attendance (
        id            TEXT PRIMARY KEY,
        staff_id      TEXT NOT NULL,
        clock_in_at   TEXT NOT NULL,
        clock_out_at  TEXT,
        version       INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX idx_attendance_open ON attendance(staff_id, clock_out_at);
    `,
  },
  {
    id: 14,
    name: 'service-charge',
    sql: `
      -- The service charge on the order (OrderServiceCharge as JSON); NULL = none.
      ALTER TABLE orders ADD COLUMN service_charge TEXT;
    `,
  },
];
