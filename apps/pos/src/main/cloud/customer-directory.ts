import { randomUUID } from 'node:crypto';
import { customerPhoneSearchKey, normalizeCustomerPhone, type CustomerRecord } from '@dineflow/shared-types';
import type { PosDatabase } from '../db/database.js';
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
}

/** Local encrypted customer cache, shared between tills through the cloud. */
export class CustomerDirectory {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
    private readonly now: () => number,
  ) {}

  search(tenantId: string, countryCode: string, query: string): CustomerRecord[] {
    if (!query.trim()) return [];
    const phoneKey = customerPhoneSearchKey(query, countryCode);
    const rows = this.db
      .prepare(
        `SELECT tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty
         FROM customer_cache
         WHERE tenant_id = ?
           AND ((? <> '' AND phone_normalized LIKE ?) OR lower(name) LIKE lower(?))
         ORDER BY name, phone_normalized
         LIMIT 12`,
      )
      .all(tenantId, phoneKey, `${phoneKey}%`, `%${query.trim()}%`) as CustomerRow[];
    return rows.map(toCustomerRecord);
  }

  saveLocal(tenantId: string, countryCode: string, input: CustomerInput): CustomerRecord {
    const name = input.name.trim();
    const phone = input.phone.trim();
    const address = input.deliveryAddress?.trim() || null;
    if (!name || name.length > 120 || phone.length > 30 || (address?.length ?? 0) > 400) {
      throw new Error('Enter a customer name, valid phone number, and valid address.');
    }
    const phoneNormalized = normalizeCustomerPhone(phone, countryCode);
    const updatedAt = new Date(this.now()).toISOString();
    const existing = this.db.prepare('SELECT id FROM customer_cache WHERE tenant_id = ? AND phone_normalized = ?').get(tenantId, phoneNormalized) as { id: string } | undefined;
    this.db
      .prepare(
        `INSERT INTO customer_cache (tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(tenant_id, phone_normalized) DO UPDATE SET
           name = excluded.name,
           phone = excluded.phone,
           delivery_address = excluded.delivery_address,
           updated_at = excluded.updated_at,
           dirty = 1`,
      )
      .run(tenantId, existing?.id ?? randomUUID(), name, phone, phoneNormalized, address, updatedAt);
    return this.byPhone(tenantId, phoneNormalized)!;
  }

  byPhoneNumber(tenantId: string, countryCode: string, phone: string): CustomerRecord | null {
    return this.byPhone(tenantId, normalizeCustomerPhone(phone, countryCode));
  }

  async sync(tenantId: string, creds: DeviceCredentials): Promise<void> {
    const dirty = this.db
      .prepare(
        `SELECT tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty
         FROM customer_cache WHERE tenant_id = ? AND dirty = 1 ORDER BY updated_at`,
      )
      .all(tenantId) as CustomerRow[];

    for (const row of dirty) {
      const saved = await this.cloud.saveCustomer(creds, {
        name: row.name,
        phone: row.phone,
        deliveryAddress: row.delivery_address,
      });
      this.db
        .prepare(
          `UPDATE customer_cache
           SET id = ?, name = ?, phone = ?, delivery_address = ?, updated_at = ?, dirty = 0
           WHERE tenant_id = ? AND phone_normalized = ? AND updated_at = ?`,
        )
        .run(saved.id, saved.name, saved.phone, saved.deliveryAddress, saved.updatedAt, tenantId, row.phone_normalized, row.updated_at);
    }

    const remote = await this.cloud.customers(creds);
    const upsert = this.db.prepare(
      `INSERT INTO customer_cache (tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(tenant_id, phone_normalized) DO UPDATE SET
         id = excluded.id,
         name = excluded.name,
         phone = excluded.phone,
         delivery_address = excluded.delivery_address,
         updated_at = excluded.updated_at
       WHERE customer_cache.dirty = 0`,
    );
    this.db.transaction(() => {
      for (const customer of remote) {
        upsert.run(tenantId, customer.id, customer.name, customer.phone, customer.phoneNormalized, customer.deliveryAddress, customer.updatedAt);
      }
    })();
  }

  private byPhone(tenantId: string, phoneNormalized: string): CustomerRecord | null {
    const row = this.db
      .prepare(
        `SELECT tenant_id, id, name, phone, phone_normalized, delivery_address, updated_at, dirty
         FROM customer_cache WHERE tenant_id = ? AND phone_normalized = ?`,
      )
      .get(tenantId, phoneNormalized) as CustomerRow | undefined;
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
  };
}
