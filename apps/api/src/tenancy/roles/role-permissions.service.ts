import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  StaffRole,
  type RolePermissions,
} from '@dineflow/shared-types';
import { RolePermissionsEntity } from '../entities/role-permissions.entity.js';
import type { TenantContext } from '../context/tenant-context.js';
import { assertCanGrantRole } from '../context/roles.js';
import type { UpdateRolePermissionsDto } from './role-permissions.dto.js';
import { AuditService } from '../../audit/audit.service.js';

@Injectable()
export class RolePermissionsService {
  constructor(
    @InjectRepository(RolePermissionsEntity)
    private readonly repo: Repository<RolePermissionsEntity>,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** The permission list in force for every role: the tenant's own, or the default (version 0). */
  async listEffective(tenantId: string): Promise<RolePermissions[]> {
    const rows = await this.repo.find({ where: { tenantId } });
    const byRole = new Map(rows.map((r) => [r.role, r]));
    return Object.values(StaffRole).map((role) => {
      const row = byRole.get(role);
      if (row) {
        return {
          role,
          permissions: sortPermissions(row.permissions),
          maxDiscountPercent: row.maxDiscountPercent,
          version: row.version,
        };
      }
      const defaults = DEFAULT_ROLE_PERMISSIONS[role];
      return {
        role,
        permissions: [...defaults.permissions],
        maxDiscountPercent: defaults.maxDiscountPercent,
        version: 0,
      };
    });
  }

  /**
   * Changes one role's permissions. OWNER's cannot be changed, and nobody can
   * change a role at or above their own (an OWNER can change any other role).
   */
  async update(ctx: TenantContext, role: StaffRole, dto: UpdateRolePermissionsDto): Promise<RolePermissions> {
    if (!Object.values(StaffRole).includes(role)) {
      throw new BadRequestException(`Unknown role ${role}`);
    }
    if (role === StaffRole.OWNER) {
      throw new BadRequestException("The OWNER role always has every permission");
    }
    assertCanGrantRole(ctx, role);

    const existing = await this.repo.findOne({ where: { tenantId: ctx.tenantId, role } });
    const before = existing?.permissions ?? [...DEFAULT_ROLE_PERMISSIONS[role].permissions];
    const row =
      existing ?? this.repo.create({ tenantId: ctx.tenantId, role, version: 0 });
    row.permissions = sortPermissions(dto.permissions);
    row.maxDiscountPercent = dto.maxDiscountPercent;
    row.version = row.version + 1;
    const saved = await this.repo.save(row);
    await this.audit?.record(ctx, {
      action: 'role_permissions.updated',
      entityType: 'role',
      entityId: role,
      detail: {
        added: saved.permissions.filter((p) => !before.includes(p)),
        removed: before.filter((p) => !saved.permissions.includes(p as never)),
        maxDiscountPercent: saved.maxDiscountPercent,
        version: saved.version,
      },
    });
    return {
      role,
      permissions: saved.permissions,
      maxDiscountPercent: saved.maxDiscountPercent,
      version: saved.version,
    };
  }
}

/** Stable order, so two equal lists always look the same in sync payloads and tests. */
function sortPermissions<T extends string>(permissions: T[]): T[] {
  const order = new Map<string, number>(ALL_PERMISSIONS.map((p, i) => [p, i]));
  return [...new Set(permissions)].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}
