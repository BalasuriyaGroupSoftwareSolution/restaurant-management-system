import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { TILL_ROLES, type TerminalStaffSnapshot } from '@dineflow/shared-types';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';
import { RolePermissionsService } from '../roles/role-permissions.service.js';

/**
 * Gives a paired POS what it needs to sign staff in while offline.
 *
 * PIN hashes leave the cloud only here, only to an authenticated terminal, and
 * only for staff who can work at that terminal's branch. The POS keeps them in
 * its encrypted database (SQLCipher, key protected by Windows DPAPI) and locks
 * a PIN after repeated wrong tries.
 */
@Injectable()
export class TerminalStaffService {
  constructor(
    @InjectRepository(StaffMemberEntity)
    private readonly staff: Repository<StaffMemberEntity>,
    private readonly roles: RolePermissionsService,
  ) {}

  async snapshot(terminal: TerminalEntity): Promise<TerminalStaffSnapshot> {
    const [members, roles] = await Promise.all([
      this.staff.find({
        where: [
          { tenantId: terminal.tenantId, branchId: terminal.branchId, active: true },
          { tenantId: terminal.tenantId, branchId: IsNull(), active: true },
        ],
        order: { displayName: 'ASC' },
      }),
      this.roles.listEffective(terminal.tenantId),
    ]);
    return {
      branchId: terminal.branchId,
      // Back-office-only roles (ACCOUNTANT) never get a PIN hash on a till.
      staff: members.filter((m) => TILL_ROLES.includes(m.role)).map((m) => ({
        id: m.id,
        displayName: m.displayName,
        role: m.role,
        pinHash: m.pinHash,
        pinUpdatedAt: m.pinUpdatedAt ? m.pinUpdatedAt.toISOString() : null,
      })),
      roles,
      generatedAt: new Date().toISOString(),
    };
  }
}
