import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { vi } from 'vitest';
import { StaffRole, TENANT_HEADER, TenantStatus } from '@dineflow/shared-types';
import { TenantContextGuard } from './tenant-context.guard.js';
import type { RequestWithTenant } from './tenant-context.js';

function makeContext(req: Partial<RequestWithTenant>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('TenantContextGuard', () => {
  const tenant = { id: 't1', status: TenantStatus.ACTIVE };
  const member = { id: 's1', tenantId: 't1', userId: 'u1', role: StaffRole.MANAGER, branchId: 'b1', active: true };
  let staffRepo: { findOne: ReturnType<typeof vi.fn> };
  let tenantRepo: { findOne: ReturnType<typeof vi.fn> };
  let reflector: Reflector;
  let guard: TenantContextGuard;

  beforeEach(() => {
    staffRepo = { findOne: vi.fn().mockResolvedValue(member) };
    tenantRepo = { findOne: vi.fn().mockResolvedValue(tenant) };
    reflector = new Reflector();
    guard = new TenantContextGuard(reflector, staffRepo as never, tenantRepo as never);
  });

  it('sets the tenant context for a member', async () => {
    const req = { user: { id: 'u1' }, headers: { [TENANT_HEADER]: 't1' } } as unknown as RequestWithTenant;
    await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
    expect(req.tenantContext).toEqual({
      tenantId: 't1',
      userId: 'u1',
      staffMemberId: 's1',
      role: StaffRole.MANAGER,
      branchId: 'b1',
    });
    expect(staffRepo.findOne).toHaveBeenCalledWith({ where: { tenantId: 't1', userId: 'u1', active: true } });
  });

  it('needs a logged-in user and the tenant header', async () => {
    await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toThrow(UnauthorizedException);
    await expect(
      guard.canActivate(makeContext({ user: { id: 'u1' }, headers: {} } as never)),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses non-members and suspended tenants', async () => {
    const req = { user: { id: 'u1' }, headers: { [TENANT_HEADER]: 't1' } } as never;
    staffRepo.findOne.mockResolvedValueOnce(null);
    await expect(guard.canActivate(makeContext(req))).rejects.toThrow(ForbiddenException);
    tenantRepo.findOne.mockResolvedValueOnce({ ...tenant, status: TenantStatus.SUSPENDED });
    await expect(guard.canActivate(makeContext(req))).rejects.toThrow('suspended');
  });

  it('enforces the roles a route allows', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([StaffRole.OWNER, StaffRole.ADMIN]);
    const req = { user: { id: 'u1' }, headers: { [TENANT_HEADER]: 't1' } } as never;
    await expect(guard.canActivate(makeContext(req))).rejects.toThrow('role');
  });
});
