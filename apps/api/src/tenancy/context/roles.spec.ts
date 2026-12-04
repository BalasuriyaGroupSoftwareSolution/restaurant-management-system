import { ForbiddenException } from '@nestjs/common';
import { StaffRole } from '@dineflow/shared-types';
import { assertBranchAccess, assertCanGrantRole, assertTenantWideAccess } from './roles.js';
import type { TenantContext } from './tenant-context.js';

const ctx = (role: StaffRole, branchId: string | null = null): TenantContext => ({
  tenantId: 't1',
  userId: 'u1',
  staffMemberId: 's1',
  role,
  branchId,
});

describe('roles', () => {
  it('lets an owner grant any role, including owner', () => {
    expect(() => assertCanGrantRole(ctx(StaffRole.OWNER), StaffRole.OWNER)).not.toThrow();
  });

  it('stops anyone else granting their own role or higher', () => {
    expect(() => assertCanGrantRole(ctx(StaffRole.ADMIN), StaffRole.ADMIN)).toThrow(ForbiddenException);
    expect(() => assertCanGrantRole(ctx(StaffRole.MANAGER), StaffRole.ADMIN)).toThrow(ForbiddenException);
    expect(() => assertCanGrantRole(ctx(StaffRole.MANAGER), StaffRole.CASHIER)).not.toThrow();
  });

  it('limits branch staff to their own branch', () => {
    expect(() => assertBranchAccess(ctx(StaffRole.MANAGER, 'b1'), 'b1')).not.toThrow();
    expect(() => assertBranchAccess(ctx(StaffRole.MANAGER, 'b1'), 'b2')).toThrow(ForbiddenException);
    expect(() => assertBranchAccess(ctx(StaffRole.ADMIN, null), 'b2')).not.toThrow();
  });

  it('keeps the shared menu to staff who work across all branches', () => {
    expect(() => assertTenantWideAccess(ctx(StaffRole.ADMIN, null))).not.toThrow();
    expect(() => assertTenantWideAccess(ctx(StaffRole.MANAGER, 'b1'))).toThrow(ForbiddenException);
  });
});
