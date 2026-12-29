import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { Permission, StaffRole } from '@dineflow/shared-types';
import { CryptoService } from '../../crypto/crypto.service.js';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';
import { RolePermissionsService } from '../roles/role-permissions.service.js';
import { TerminalStaffService } from './terminal-staff.service.js';

describe('TerminalStaffService', () => {
  it('durably locks out a staff PIN after five failed attempts', async () => {
    const state = { failedCount: 0, lockCount: 0, lockedUntil: null as Date | null };
    const query = vi.fn(async (sql: string, parameters: unknown[]) => {
      if (sql.includes('SELECT "failedCount"')) return [{ ...state }];
      if (sql.includes('DELETE FROM terminal_staff_pin_attempt')) {
        state.failedCount = 0;
        state.lockCount = 0;
        state.lockedUntil = null;
      } else if (sql.includes('"lockCount" = $3')) {
        state.failedCount = 0;
        state.lockCount = Number(parameters[2]);
        state.lockedUntil = parameters[3] as Date;
      } else if (sql.includes('UPDATE terminal_staff_pin_attempt')) {
        state.failedCount = Number(parameters[2]);
      }
      return [];
    });
    const dataSource = {
      transaction: vi.fn((callback: (manager: { query: typeof query }) => unknown) => callback({ query })),
    };
    const staff = {
      find: vi.fn().mockResolvedValue([{
        id: 'staff-000001',
        displayName: 'Cashier',
        role: StaffRole.CASHIER,
        pinHash: 'stored-hash',
        pinUpdatedAt: null,
      }]),
    };
    const roles = {
      listEffective: vi.fn().mockResolvedValue([{
        role: StaffRole.CASHIER,
        permissions: [Permission.ORDER_TAKE, Permission.PAYMENT_TAKE],
      }]),
    };
    const crypto = { compare: vi.fn().mockResolvedValue(false) };
    const module = await Test.createTestingModule({
      providers: [
        TerminalStaffService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(StaffMemberEntity), useValue: staff },
        { provide: RolePermissionsService, useValue: roles },
        { provide: CryptoService, useValue: crypto },
      ],
    }).compile();
    const service = module.get(TerminalStaffService);
    const terminal = { tenantId: 'tenant-000001', branchId: 'branch-000001' } as TerminalEntity;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(service.signIn(terminal, 'staff-000001', 'wrong')).rejects.toMatchObject({ status: 401 });
    }
    await expect(service.signIn(terminal, 'staff-000001', 'wrong')).rejects.toMatchObject({ status: 429 });
    expect(state.lockCount).toBe(1);
    expect(state.lockedUntil?.getTime()).toBeGreaterThan(Date.now());

    await expect(service.signIn(terminal, 'staff-000001', 'correct')).rejects.toMatchObject({ status: 429 });
    expect(crypto.compare).toHaveBeenCalledTimes(5);
  }, 15_000);
});
