import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { StaffRole } from '@dineflow/shared-types';
import { TenantContextGuard } from './tenant-context.guard.js';
import { ALLOW_SUSPENDED_KEY, TENANT_ROLES_KEY } from './tenant-context.js';

/**
 * Marks a controller or route as tenant-scoped. The request must carry the
 * `x-dineflow-tenant` header, and the logged-in user must be an active staff
 * member of that tenant with one of `roles` (any role if none are given).
 */
export function TenantScoped(...roles: StaffRole[]) {
  return applyDecorators(SetMetadata(TENANT_ROLES_KEY, roles), UseGuards(TenantContextGuard));
}

/**
 * Lets a @TenantScoped() route work while the tenant is suspended, so the
 * owner can still see their subscription and how to pay (Stage 13).
 * Use it only for routes that change no restaurant data.
 */
export function AllowWhenSuspended() {
  return SetMetadata(ALLOW_SUSPENDED_KEY, true);
}
