import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { vi } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS, Permission, StaffRole } from '@dineflow/shared-types';
import { RolePermissionsService } from './role-permissions.service.js';
import type { TenantContext } from '../context/tenant-context.js';

const ctx = (role: StaffRole): TenantContext => ({
  tenantId: 't1',
  userId: 'u1',
  staffMemberId: 's1',
  role,
  branchId: null,
});

describe('RolePermissionsService', () => {
  let repo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let service: RolePermissionsService;

  beforeEach(() => {
    repo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((v) => ({ ...v })),
      save: vi.fn(async (v) => v),
    };
    service = new RolePermissionsService(repo as never);
  });

  it('returns the defaults, version 0, for roles the tenant has not changed', async () => {
    const list = await service.listEffective('t1');
    expect(list).toHaveLength(Object.values(StaffRole).length);
    const cashier = list.find((r) => r.role === StaffRole.CASHIER)!;
    expect(cashier.version).toBe(0);
    expect(cashier.permissions).toEqual([...DEFAULT_ROLE_PERMISSIONS.CASHIER.permissions]);
  });

  it('saves a change, removes duplicates and bumps the version', async () => {
    repo.findOne.mockResolvedValueOnce({ tenantId: 't1', role: StaffRole.WAITER, version: 3 });
    const result = await service.update(ctx(StaffRole.OWNER), StaffRole.WAITER, {
      permissions: [Permission.PAYMENT_TAKE, Permission.ORDER_TAKE, Permission.ORDER_TAKE],
      maxDiscountPercent: 5,
    });
    expect(result).toEqual({
      role: StaffRole.WAITER,
      permissions: [Permission.ORDER_TAKE, Permission.PAYMENT_TAKE],
      maxDiscountPercent: 5,
      version: 4,
    });
  });

  it('never changes OWNER, and stops an ADMIN changing ADMIN', async () => {
    await expect(
      service.update(ctx(StaffRole.OWNER), StaffRole.OWNER, { permissions: [], maxDiscountPercent: 0 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update(ctx(StaffRole.ADMIN), StaffRole.ADMIN, { permissions: [], maxDiscountPercent: 0 }),
    ).rejects.toThrow(ForbiddenException);
  });
});
