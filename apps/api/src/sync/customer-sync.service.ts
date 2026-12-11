import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { CustomerStatsEntity } from '../customers/entities/customer-stats.entity.js';
import { DataSource, In } from 'typeorm';
import { CustomerStatus, type CustomerRecord, type CustomerSummary } from '@dineflow/shared-types';
import { SalesOrderEntity } from './entities/sales-order.entity.js';
import { localHourAndWeekday, purchaseStats } from '../customers/customer-stats.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { AuditLogEntity } from '../audit/audit-log.entity.js';
import { cleanEmail, nextCustomerSeq, normalisePhoneOrThrow, toCustomerRecord } from '../customers/customer-records.js';

export interface CustomerInput {
  name: string;
  phone: string;
  deliveryAddress?: string | null;
  email?: string | null;
  marketingConsent?: boolean;
}

/**
 * Customers for the tills (GET/POST /sync/customers).
 *
 * Conflict rules: the phone number is the key, so a customer added on two
 * offline tills becomes one customer. A till may change the name, address,
 * e-mail and consent; it can never change a customer's status, so a customer
 * deactivated or erased in the back office does not come back from a till.
 */
@Injectable()
export class CustomerSyncService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly intelligence: CustomerIntelligenceService,
  ) {}

  /** Every customer, or only those changed after `since` (ISO time), oldest change first. */
  async list(terminal: TerminalEntity, since?: string): Promise<CustomerRecord[]> {
    const after = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : null;
    const qb = this.dataSource.getRepository(CustomerEntity).createQueryBuilder('c').where('c."tenantId" = :t', { t: terminal.tenantId });
    // Tills send back the updatedAt they were given, which has millisecond precision only.
    if (after) qb.andWhere(`date_trunc('milliseconds', c."updatedAt") > :after`, { after }).orderBy('c."updatedAt"', 'ASC').addOrderBy('c.id', 'ASC');
    else qb.orderBy('c.name', 'ASC').addOrderBy('c."phoneNormalized"', 'ASC');
    const rows = await qb.getMany();
    // Groups and paid order count, so a till can apply group promotions offline.
    const stats = rows.length
      ? new Map((await this.dataSource.getRepository(CustomerStatsEntity).find({ where: { tenantId: terminal.tenantId, customerId: In(rows.map((r) => r.id)) }, select: { customerId: true, orders: true, segments: true } })).map((s) => [s.customerId, s]))
      : new Map<string, CustomerStatsEntity>();
    // Loyalty points, so a till can show and use them offline. The cloud stays the record of the balance.
    const points = rows.length
      ? new Map(((await this.dataSource.query(`SELECT "customerId", points, tier FROM loyalty_account WHERE "tenantId" = $1 AND "customerId" = ANY($2)`, [terminal.tenantId, rows.map((r) => r.id)])) as { customerId: string; points: number; tier: string | null }[]).map((a) => [a.customerId, a]))
      : new Map<string, { points: number; tier: string | null }>();
    return rows.map((r) => ({ ...toCustomerRecord(r), paidOrders: stats.get(r.id)?.orders ?? 0, segments: stats.get(r.id)?.segments ?? [], loyaltyPoints: points.get(r.id)?.points ?? null, loyaltyTier: points.get(r.id)?.tier ?? null }));
  }

  /**
   * A customer's purchase summary for the till (every branch). The till only
   * shows it to staff with the customer.view permission.
   */
  async summary(terminal: TerminalEntity, customerId: string): Promise<CustomerSummary> {
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: terminal.tenantId, id: customerId } });
    if (!customer || customer.status === CustomerStatus.Erased) throw new NotFoundException('Customer not found');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: terminal.tenantId });
    const orders = await this.dataSource.getRepository(SalesOrderEntity).find({ where: { tenantId: terminal.tenantId, customerId } });
    const stats = purchaseStats(
      orders.map((o) => {
        const at = o.paidAt ?? o.openedAt;
        return { status: o.status, totalMinor: o.totalMinor, discountMinor: o.discountMinor, businessDate: o.businessDate, at, ...localHourAndWeekday(at, tenant.timeZone), lines: o.snapshot.lines };
      }),
    );
    return {
      customerId,
      source: 'CLOUD',
      orders: stats.orders,
      totalSpendMinor: stats.totalSpendMinor,
      averageOrderMinor: stats.averageOrderMinor,
      firstPurchaseAt: stats.firstPurchaseAt,
      lastPurchaseAt: stats.lastPurchaseAt,
      favouriteProducts: stats.favouriteProducts.slice(0, 3).map((p) => ({ id: p.id, name: p.name, orders: p.orders })),
      segments: await this.intelligence.segmentsOf(terminal.tenantId, customerId),
    };
  }

  async upsert(terminal: TerminalEntity, input: CustomerInput): Promise<CustomerRecord> {
    try {
      return await this.save(terminal, input);
    } catch (error) {
      // Two tills sending the same new number at once: the second one updates.
      if (isUniqueViolation(error)) return this.save(terminal, input);
      throw error;
    }
  }

  private async save(terminal: TerminalEntity, input: CustomerInput): Promise<CustomerRecord> {
    const name = input.name.trim();
    const phone = input.phone.trim();
    const address = input.deliveryAddress?.trim() || null;
    if (!name || name.length > 120 || phone.length > 30 || (address?.length ?? 0) > 400) {
      throw new BadRequestException('Enter a customer name and valid phone number.');
    }
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: terminal.tenantId });
    const phoneNormalized = normalisePhoneOrThrow(phone, tenant.countryCode);
    const email = input.email === undefined ? undefined : cleanEmail(input.email);

    return this.dataSource.transaction(async (m) => {
      const existing = await m.findOne(CustomerEntity, {
        where: { tenantId: terminal.tenantId, phoneNormalized },
        lock: { mode: 'pessimistic_write' },
      });
      const consentChanged = input.marketingConsent !== undefined && input.marketingConsent !== (existing?.marketingConsent ?? false);
      const row = existing ?? m.create(CustomerEntity, {
        tenantId: terminal.tenantId,
        seq: await nextCustomerSeq(m, terminal.tenantId),
        phoneNormalized,
        source: 'POS',
      });
      row.name = name;
      row.phone = phone;
      row.deliveryAddress = address;
      if (email !== undefined) row.email = email;
      if (consentChanged) {
        row.marketingConsent = input.marketingConsent!;
        row.consentChangedAt = new Date();
        row.consentChangedBy = `terminal:${terminal.id}`;
      }
      const saved = await m.save(row);
      await m.save(
        m.create(AuditLogEntity, {
          tenantId: terminal.tenantId,
          action: existing ? 'customer.update' : 'customer.create',
          entityType: 'customer',
          entityId: saved.id,
          staffMemberId: null,
          terminalId: terminal.id,
          detail: consentChanged ? { marketingConsent: saved.marketingConsent } : null,
        }),
      );
      return toCustomerRecord(saved);
    });
  }
}
