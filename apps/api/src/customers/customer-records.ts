import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  CustomerStatus,
  customerCode,
  isPlausibleEmail,
  normalizeCustomerPhone,
  type CustomerRecord,
} from '@dineflow/shared-types';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';

/**
 * Customer helpers shared by the back office (CustomersService) and the tills
 * (CustomerSyncService), so both save customers by the same rules.
 */

/** The phone number in the tenant's normal form, or a 400 the user can read. */
export function normalisePhoneOrThrow(phone: string, countryCode: string): string {
  try {
    return normalizeCustomerPhone(phone, countryCode);
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : 'Enter a valid phone number.');
  }
}

export function cleanEmail(email: string | null | undefined): string | null {
  const e = email?.trim().toLowerCase() || null;
  if (e && !isPlausibleEmail(e)) throw new BadRequestException('Enter a valid e-mail address.');
  return e;
}

/**
 * The next customer number for a tenant. Locks the tenant row, so two
 * customers saved at the same moment never get the same number.
 */
export async function nextCustomerSeq(m: EntityManager, tenantId: string): Promise<number> {
  await m.query(`SELECT id FROM tenant WHERE id = $1 FOR UPDATE`, [tenantId]);
  const [row] = (await m.query(`SELECT coalesce(max(seq), 0) + 1 AS next FROM customer WHERE "tenantId" = $1`, [tenantId])) as { next: number | string }[];
  return Number(row!.next);
}

/** What a till receives. An erased customer is sent with no personal data, so tills drop it. */
export function toCustomerRecord(row: CustomerEntity): CustomerRecord {
  const erased = row.status === CustomerStatus.Erased;
  return {
    id: row.id,
    name: erased ? '' : row.name,
    phone: erased ? '' : row.phone,
    phoneNormalized: row.phoneNormalized,
    deliveryAddress: erased ? null : row.deliveryAddress,
    updatedAt: row.updatedAt.toISOString(),
    code: customerCode(row.seq),
    email: erased ? null : row.email,
    status: row.status,
    marketingConsent: row.marketingConsent,
  };
}

/**
 * The saved customer an order from a till is for. Uses the till's customer id
 * when it is a cloud id of this tenant; otherwise (a customer added offline,
 * or an older till) the phone number on the order. null = walk-in.
 */
export async function findCustomerForOrder(
  m: EntityManager,
  tenantId: string,
  countryCode: string,
  order: { customerId?: string | null; customerPhone: string | null },
): Promise<string | null> {
  if (order.customerId && order.customerId.length <= 12) {
    const byId = await m.findOne(CustomerEntity, { where: { tenantId, id: order.customerId }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (!order.customerPhone) return null;
  let phoneNormalized: string;
  try {
    phoneNormalized = normalizeCustomerPhone(order.customerPhone, countryCode);
  } catch {
    return null;
  }
  const byPhone = await m.findOne(CustomerEntity, { where: { tenantId, phoneNormalized }, select: { id: true } });
  return byPhone?.id ?? null;
}
