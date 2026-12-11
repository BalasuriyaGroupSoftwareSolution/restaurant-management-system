import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * Who changed what in the back office (customers, promotions, loyalty).
 * Rows are only ever added. `detail` never holds a full customer record,
 * only the names of changed fields, so the log does not copy personal data.
 */
@Entity('audit_log')
@Index('IDX_AUDIT_LOG_ENTITY', ['tenantId', 'entityType', 'entityId'])
@Index('IDX_AUDIT_LOG_TIME', ['tenantId', 'createdAt'])
export class AuditLogEntity extends TenantOwnedEntity {
  /** e.g. customer.update, promotion.approve. */
  @Column({ type: 'varchar', length: 60 })
  action!: string;

  @Column({ type: 'varchar', length: 40 })
  entityType!: string;

  @Column({ type: 'varchar', length: 40 })
  entityId!: string;

  /** The staff member, or null when a till did it. */
  @Column({ type: 'varchar', length: 12, nullable: true })
  staffMemberId!: string | null;

  @Column({ type: 'varchar', length: 12, nullable: true })
  terminalId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  detail!: Record<string, unknown> | null;
}
