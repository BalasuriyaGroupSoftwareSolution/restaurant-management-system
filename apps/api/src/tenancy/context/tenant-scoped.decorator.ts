import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { StaffRole } from '@dineflow/shared-types';
import { TenantContextGuard } from './tenant-context.guard.js';
import { TENANT_ROLES_KEY } from './tenant-context.js';

/**
 * Marks a controller or route as tenant-scoped. The request must carry the
 * `x-dineflow-tenant` header, and the logged-in user must be an active staff
 * member of that tenant with one of `roles` (any role if none are given).
 */
export function TenantScoped(...roles: StaffRole[]) {
  return applyDecorators(SetMetadata(TENANT_ROLES_KEY, roles), UseGuards(TenantContextGuard));
}
