import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { AuditLogEntity } from './audit-log.entity.js';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  detail?: Record<string, unknown> | null;
}

/** Writes the back office audit log. Pass the transaction's manager so the entry commits with the change. */
@Injectable()
export class AuditService {
  constructor(private readonly dataSource: DataSource) {}

  async record(ctx: TenantContext, entry: AuditEntry, m: EntityManager = this.dataSource.manager): Promise<void> {
    await m.save(m.create(AuditLogEntity, {
      tenantId: ctx.tenantId,
      staffMemberId: ctx.staffMemberId,
      terminalId: null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      detail: entry.detail ?? null,
    }));
  }

  async list(ctx: TenantContext, entityType: string, entityId: string, limit = 50) {
    return this.dataSource.getRepository(AuditLogEntity).find({
      where: { tenantId: ctx.tenantId, entityType, entityId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
