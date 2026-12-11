import { randomUUID } from 'node:crypto';
import { CustomerStatus, customerPhoneSearchKey, normalizeCustomerPhone, type CustomerRecord } from '@dineflow/shared-types';
import { getMeta, setMeta, type PosDatabase } from '../db/database.js';
import type { CloudClient, CustomerInput, DeviceCredentials } from './cloud-client.js';

interface CustomerRow {
  tenant_id: string;
  id: string;
  name: string;
  phone: string;
  phone_normalized: string;
  delivery_address: string | null;
  updated_at: string;
  dirty: number;
  code: string | null;
  email: string | null;
  status: string;
  marketing_consent: number;
}

const COLUMNS = 'tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty, code, email, status, marketing_consent';
/** The newest updatedAt the till has from the cloud, so the next sync asks only for later changes. */
const SINCE_KEY = 'customer_sync_since';

export class CustomerDeactivatedError extends Error {}

/**
 * The till's copy of the restaurant's customers (encrypted SQLite), shared
 * between tills through the cloud.
 *
 * Rules:
 * - The phone number is the key. A customer added offline on two tills is
 *   one customer once both have synced.
 * - Status comes only from the cloud. A deactivated customer is kept (old
 *   orders point at them) but is not offered; an erased one is deleted here.
 * - A customer saved offline gets a local id. When the cloud answers with its
 *   own id, local orders that are not sent yet move to it.
 */
export class CustomerDirectory {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
    private readonly now: () => number,
  ) {}

  search(tenantId: string, countryCode: string, query: string): CustomerRecord[] {
    const q = query.trim();
    if (!q) return [];
    const phoneKey = customerPhoneSearchKey(q, countryCode);
    const code = /^c?0*(\d{1,9})$/i.exec(q);
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM customer_cache
         WHERE tenant_id = ? AND status = 'ACTIVE'
           AND ((? <> '' AND phone_normalized LIKE ?) OR lower(name) LIKE lower(?) OR (? <> '' AND upper(code) = ?))
         ORDER BY name, phone_normalized
         LIMIT 12`,
      )
      .all(tenantId, phoneKey, `${phoneKey}%`, `%${q}%`, code ? 'x' : '', code ? `C${code[1]!.padStart(5, '0')}` : '') as CustomerRow[];
    return rows.map(toCustomerRecord);
  }

  byId(tenantId: string, id: string): CustomerRecord | null {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM customer_cache WHERE tenant_id = ? AND id = ?`).get(tenantId, id) as CustomerRow | undefined;
    return row ? toCustomerRecord(row) : null;
  }

  saveLocal(tenantId: string, countryCode: string, input: CustomerInput): CustomerRecord {
    const name = input.name.trim();
    const phone = input.phone.trim();
    const address = input.deliveryAddress?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    if (!name || name.length > 120 || phone.length > 30 || (address?.length ?? 0) > 400 || (email?.length ?? 0) > 254) {
      throw new Error('Enter a customer name, valid phone number, and valid address.');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid e-mail address.');
    const phoneNormalized = normalizeCustomerPhone(phone, countryCode);
    const updatedAt = new Date(this.now()).toISOString();
    const existing = this.db.prepare(`SELECT ${COLUMNS} FROM customer_cache WHERE tenant_id = ? AND phone_normalized = ?`).get(tenantId, phoneNormalized) as CustomerRow | undefined;
    if (existing && existing.status !== CustomerStatus.Active) {
      throw new CustomerDeactivatedError('This customer is deactivated. A manager can reactivate them in the back office.');
    }
    const consent = input.marketingConsent === undefined ? (existing?.marketing_consent ?? 0) : input.marketingConsent ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO customer_cache (tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty, code, email, status, marketing_consent)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'ACTIVE', ?)
         ON CONFLICT(tenant_id, phone_normalized) DO UPDATE SET
           name = excluded.name,
           phone = excluded.phone,
           delivery_address = excluded.delivery_address,
           email = coalesce(excluded.email, customer_cache.email),
           marketing_consent = excluded.marketing_consent,
           updated_at = excluded.updated_at,
           dirty = 1`,
      )
      .run(tenantId, existing?.id ?? randomUUID(), name, phone, phoneNormalized, address, updatedAt, email, consent);
    return this.byPhone(tenantId, phoneNormalized)!;
  }

  byPhoneNumber(tenantId: string, countryCode: string, phone: string): CustomerRecord | null {
    return this.byPhone(tenantId, normalizeCustomerPhone(phone, countryCode));
  }

  async sync(tenantId: string, creds: DeviceCredentials): Promise<void> {
    const dirty = this.db.prepare(`SELECT ${COLUMNS} FROM customer_cache WHERE tenant_id = ? AND dirty = 1 ORDER BY updated_at`).all(tenantId) as CustomerRow[];

    for (const row of dirty) {
      const saved = await this.cloud.saveCustomer(creds, {
        name: row.name,
        phone: row.phone,
        deliveryAddress: row.delivery_address,
        email: row.email,
        marketingConsent: row.marketing_consent === 1,
      });
      this.db.transaction(() => {
        const changed = this.db
          .prepare(
            `UPDATE customer_cache
             SET id = ?, name = ?, phone = ?, delivery_address = ?, updated_at = ?, dirty = 0, code = ?, email = ?, status = ?, marketing_consent = ?
             WHERE tenant_id = ? AND phone_normalized = ? AND updated_at = ?`,
          )
          .run(saved.id, saved.name, saved.phone, saved.deliveryAddress, saved.updatedAt, saved.code ?? null, saved.email ?? null, saved.status ?? 'ACTIVE', saved.marketingConsent ? 1 : 0, tenantId, row.phone_normalized, row.updated_at);
        // Orders taken while the customer only had a local id now point at the cloud's id.
        if (changed.changes > 0 && saved.id !== row.id) this.db.prepare('UPDATE orders SET customer_id = ? WHERE customer_id = ?').run(saved.id, row.id);
      })();
    }

    const since = getMeta(this.db, SINCE_KEY);
    // Taken before asking: orders the cloud had by now are in the balances it sends.
    const pulledAt = new Date(this.now()).toISOString();
    const remote = await this.cloud.customers(creds, since);
    const upsert = this.db.prepare(
      `INSERT INTO customer_cache (tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty, code, email, status, marketing_consent)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, phone_normalized) DO UPDATE SET
         id = excluded.id,
         name = excluded.name,
         phone = excluded.phone,
         delivery_address = excluded.delivery_address,
         updated_at = excluded.updated_at,
         code = excluded.code,
         email = excluded.email,
         status = excluded.status,
         marketing_consent = excluded.marketing_consent
       WHERE customer_cache.dirty = 0`,
    );
    this.db.transaction(() => {
      let newest = since;
      for (const c of remote) {
        if (!newest || c.updatedAt > newest) newest = c.updatedAt;
        if (c.status === CustomerStatus.Erased) {
          // Personal data was erased on request: remove it from this till too.
          this.db.prepare('DELETE FROM customer_cache WHERE tenant_id = ? AND id = ?').run(tenantId, c.id);
          this.db.prepare('UPDATE orders SET customer_name = NULL, customer_phone = NULL, delivery_address = NULL WHERE customer_id = ?').run(c.id);
          continue;
        }
        // Same id, new phone number (changed in the back office): drop the old row first.
        this.db.prepare('DELETE FROM customer_cache WHERE tenant_id = ? AND id = ? AND phone_normalized <> ? AND dirty = 0').run(tenantId, c.id, c.phoneNormalized);
        upsert.run(tenantId, c.id, c.name, c.phone, c.phoneNormalized, c.deliveryAddress, c.updatedAt, c.code ?? null, c.email ?? null, c.status ?? 'ACTIVE', c.marketingConsent ? 1 : 0);
        // Customer groups and paid orders from the cloud, for group and first-purchase promotions offline.
        if (c.segments !== undefined) this.db.prepare('UPDATE customer_cache SET paid_orders = ?, segments = ? WHERE tenant_id = ? AND id = ?').run(c.paidOrders ?? 0, JSON.stringify(c.segments), tenantId, c.id);
        // Loyalty points as the cloud has them now, and when this till heard (see OrderService.loyaltyAvailable).
        if (c.loyaltyPoints !== undefined) this.db.prepare('UPDATE customer_cache SET loyalty_points = ?, loyalty_tier = ?, loyalty_pulled_at = ? WHERE tenant_id = ? AND id = ?').run(c.loyaltyPoints, c.loyaltyTier ?? null, pulledAt, tenantId, c.id);
      }
      if (newest) setMeta(this.db, SINCE_KEY, newest);
    })();
  }

  private byPhone(tenantId: string, phoneNormalized: string): CustomerRecord | null {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM customer_cache WHERE tenant_id = ? AND phone_normalized = ?`).get(tenantId, phoneNormalized) as CustomerRow | undefined;
    return row ? toCustomerRecord(row) : null;
  }
}

function toCustomerRecord(row: CustomerRow): CustomerRecord {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    phoneNormalized: row.phone_normalized,
    deliveryAddress: row.delivery_address,
    updatedAt: row.updated_at,
    code: row.code,
    email: row.email,
    status: row.status as CustomerRecord['status'],
    marketingConsent: row.marketing_consent === 1,
  };
}
