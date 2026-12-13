import { StaffRole } from '@dineflow/shared-types';
import { ForbiddenException } from '@nestjs/common';
import type { TenantContext } from './tenant-context.js';

/** Higher number = more power. Used so nobody can grant a role above their own. */
const ROLE_RANK: Record<StaffRole, number> = {
  [StaffRole.OWNER]: 60,
  [StaffRole.ADMIN]: 50,
  [StaffRole.MANAGER]: 40,
  [StaffRole.ACCOUNTANT]: 35,
  [StaffRole.CASHIER]: 30,
  [StaffRole.WAITER]: 20,
  [StaffRole.KITCHEN]: 10,
};

export function roleRank(role: StaffRole): number {
  return ROLE_RANK[role];
}

/** OWNER may grant OWNER; everyone else may only grant roles strictly below their own. */
export function assertCanGrantRole(ctx: TenantContext, role: StaffRole): void {
  const allowed =
    ctx.role === StaffRole.OWNER ? true : roleRank(role) < roleRank(ctx.role);
  if (!allowed) {
    throw new ForbiddenException(`A ${ctx.role} cannot assign the ${role} role`);
  }
}

/** Staff limited to one branch can only touch that branch. */
export function assertBranchAccess(ctx: TenantContext, branchId: string): void {
  if (ctx.branchId !== null && ctx.branchId !== branchId) {
    throw new ForbiddenException('You do not have access to this branch');
  }
}

/** Tenant-wide data (such as the shared menu) can only be changed by staff who work across all branches. */
export function assertTenantWideAccess(ctx: TenantContext): void {
  if (ctx.branchId !== null) {
    throw new ForbiddenException('Only staff who work across all branches can change this');
  }
}
