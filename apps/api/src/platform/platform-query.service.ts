import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { SubscriptionStatus } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { PlanLimitsService } from './plan-limits.service.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionEventEntity } from './entities/subscription-event.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import { SubscriptionInvoiceEntity } from './entities/subscription-invoice.entity.js';

export interface PlatformTenantRow {
  id: string;
  name: string;
  slug: string;
  tenantStatus: string;
  createdAt: string;
  status: SubscriptionStatus | null;
  planCode: string | null;
  planName: string | null;
  billingPeriod: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  branches: number;
  tills: number;
  lastSeenAt: string | null;
  lastUploadAt: string | null;
  ownerEmail: string | null;
}

/**
 * Read-only views for Balasuriya Group staff (SUPPORT and SUPER).
 * They show a restaurant's setup, never its sales or tax documents.
 */
@Injectable()
export class PlatformQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly limits: PlanLimitsService,
  ) {}

  async listTenants(search?: string, status?: SubscriptionStatus): Promise<PlatformTenantRow[]> {
    const like = search?.trim() ? `%${search.trim().replace(/[%_\\]/g, '\\$&')}%` : null;
    const rows: PlatformTenantRow[] = await this.dataSource.query(
      `SELECT t.id, t.name, t.slug, t.status AS "tenantStatus", t."createdAt",
              s.status, s."billingPeriod", s."trialEndsAt", s."currentPeriodEnd", s."graceEndsAt",
              p.code AS "planCode", p.name AS "planName",
              (SELECT count(*) FROM branch b WHERE b."tenantId" = t.id AND b.active)::int AS branches,
              (SELECT count(*) FROM terminal x WHERE x."tenantId" = t.id AND x.status IN ('UNPAIRED', 'ACTIVE'))::int AS tills,
              (SELECT max(x."lastSeenAt") FROM terminal x WHERE x."tenantId" = t.id) AS "lastSeenAt",
              (SELECT max(e."createdAt") FROM sync_event e WHERE e."tenantId" = t.id) AS "lastUploadAt",
              (SELECT u.email FROM staff_member m JOIN "user" u ON u.id = m."userId"
                WHERE m."tenantId" = t.id AND m.role = 'OWNER' AND m.active ORDER BY m."createdAt" LIMIT 1) AS "ownerEmail"
         FROM tenant t
         LEFT JOIN subscription s ON s."tenantId" = t.id
         LEFT JOIN plan p ON p.id = s."planId"
        WHERE ($1::text IS NULL OR t.name ILIKE $1 OR t.slug ILIKE $1)
          AND ($2::text IS NULL OR s.status = $2)
        ORDER BY t.name
        LIMIT 500`,
      [like, status ?? null],
    );
    return rows;
  }

  async getTenant(tenantId: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Restaurant not found');
    const [subscription, usage, branches, tills, staff, taxProfiles, events, payments, invoices] = await Promise.all([
      this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId }, relations: { plan: true } }),
      this.limits.usage(tenantId),
      this.dataSource.query(
        `SELECT id, code, name, address, active FROM branch WHERE "tenantId" = $1 ORDER BY code`,
        [tenantId],
      ),
      this.dataSource.query(
        `SELECT x.id, x.code, x.name, x.status, x."deviceLabel", x."appVersion", x."pairedAt", x."lastSeenAt", b.code AS "branchCode"
           FROM terminal x JOIN branch b ON b.id = x."branchId"
          WHERE x."tenantId" = $1 ORDER BY b.code, x.code`,
        [tenantId],
      ),
      this.dataSource.query(
        `SELECT m.id, m."displayName", m.role, m.active, m."branchId", u.email
           FROM staff_member m LEFT JOIN "user" u ON u.id = m."userId"
          WHERE m."tenantId" = $1 AND m.role IN ('OWNER', 'ADMIN', 'MANAGER') ORDER BY m.role, m."displayName"`,
        [tenantId],
      ),
      this.dataSource.query(
        `SELECT id, "legalName", tin, "vatRegistered" FROM tax_profile WHERE "tenantId" = $1 ORDER BY "legalName"`,
        [tenantId],
      ),
      this.dataSource.query(
        `SELECT e.id, e."createdAt", e.type, e."fromStatus", e."toStatus", e.reason, e.data, u.email AS "actorEmail"
           FROM subscription_event e LEFT JOIN "user" u ON u.id = e."actorUserId"
          WHERE e."tenantId" = $1 ORDER BY e."createdAt" DESC LIMIT 200`,
        [tenantId],
      ),
      this.dataSource.getRepository(SubscriptionPaymentEntity).find({ where: { tenantId }, order: { paidOn: 'DESC', createdAt: 'DESC' } }),
      this.dataSource.getRepository(SubscriptionInvoiceEntity).find({ where: { tenantId }, order: { issuedAt: 'DESC', createdAt: 'DESC' } }),
    ]);
    return { tenant, subscription, usage, branches, tills, staff, taxProfiles, events, payments, invoices };
  }

  /** The newest log lines for one restaurant (used by tests and the detail page). */
  events(tenantId: string) {
    return this.dataSource.getRepository(SubscriptionEventEntity).find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }
}
