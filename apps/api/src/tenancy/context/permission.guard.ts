import { ForbiddenException, Injectable, InternalServerErrorException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DEFAULT_ROLE_PERMISSIONS, StaffRole, type Permission } from '@dineflow/shared-types';
import { RolePermissionsEntity } from '../entities/role-permissions.entity.js';
import type { RequestWithTenant } from './tenant-context.js';

/** Metadata key for the permissions a route needs (all of them). */
export const REQUIRED_PERMISSIONS_KEY = 'dineflow:requiredPermissions';

/** The permissions a role has in a tenant: the tenant's own list, or the default. OWNER always has all. */
export async function permissionsOf(repo: Repository<RolePermissionsEntity>, tenantId: string, role: StaffRole): Promise<readonly Permission[]> {
  if (role === StaffRole.OWNER) return DEFAULT_ROLE_PERMISSIONS.OWNER.permissions;
  const row = await repo.findOne({ where: { tenantId, role } });
  return row ? row.permissions : DEFAULT_ROLE_PERMISSIONS[role].permissions;
}

/**
 * Runs after TenantContextGuard. Refuses the request unless the staff
 * member's role has every permission the route asks for, using the tenant's
 * own permission list for that role (the same list the tills use).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(RolePermissionsEntity) private readonly repo: Repository<RolePermissionsEntity>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]) ?? [];
    if (needed.length === 0) return true;
    const req = context.switchToHttp().getRequest<RequestWithTenant>();
    const ctx = req.tenantContext;
    if (!ctx) throw new InternalServerErrorException('Tenant context missing');
    const has = await permissionsOf(this.repo, ctx.tenantId, ctx.role);
    if (!needed.every((p) => has.includes(p))) throw new ForbiddenException('Your role does not allow this action');
    return true;
  }
}
