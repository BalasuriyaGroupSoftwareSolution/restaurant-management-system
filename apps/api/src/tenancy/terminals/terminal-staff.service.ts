import { ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Permission, TILL_ROLES, type TerminalStaffSnapshot } from '@dineflow/shared-types';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';
import { RolePermissionsService } from '../roles/role-permissions.service.js';
import { CryptoService } from '../../crypto/crypto.service.js';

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
    private readonly dataSource: DataSource,
    @InjectRepository(StaffMemberEntity)
    private readonly staff: Repository<StaffMemberEntity>,
    private readonly roles: RolePermissionsService,
    private readonly crypto: CryptoService,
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

  async directory(terminal: TerminalEntity) {
    const snapshot = await this.snapshot(terminal);
    const allowedRoles = new Set(
      snapshot.roles
        .filter((role) => role.permissions.includes(Permission.ORDER_TAKE) && role.permissions.includes(Permission.PAYMENT_TAKE))
        .map((role) => role.role),
    );
    return {
      branchId: snapshot.branchId,
      staff: snapshot.staff
        .filter((member) => member.pinHash !== null && allowedRoles.has(member.role))
        .map(({ id, displayName, role }) => ({ id, displayName, role })),
      generatedAt: snapshot.generatedAt,
    };
  }

  async signIn(terminal: TerminalEntity, staffId: string, pin: string) {
    const snapshot = await this.snapshot(terminal);
    const member = snapshot.staff.find((staff) => staff.id === staffId);
    const pinHash = member?.pinHash;
    if (!member || !pinHash) throw new UnauthorizedException('Staff PIN is incorrect or unavailable');
    const outcome = await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO terminal_staff_pin_attempt ("tenantId", "staffId")
         VALUES ($1, $2) ON CONFLICT ("tenantId", "staffId") DO NOTHING`,
        [terminal.tenantId, staffId],
      );
      const [attempt] = await manager.query(
        `SELECT "failedCount", "lockCount", "lockedUntil"
           FROM terminal_staff_pin_attempt
          WHERE "tenantId" = $1 AND "staffId" = $2
          FOR UPDATE`,
        [terminal.tenantId, staffId],
      ) as { failedCount: number; lockCount: number; lockedUntil: Date | null }[];
      if (attempt?.lockedUntil && attempt.lockedUntil.getTime() > Date.now()) {
        return { status: 'locked' as const, remainingMs: attempt.lockedUntil.getTime() - Date.now() };
      }
      if (await this.crypto.compare(pin, pinHash)) {
        await manager.query(
          `DELETE FROM terminal_staff_pin_attempt WHERE "tenantId" = $1 AND "staffId" = $2`,
          [terminal.tenantId, staffId],
        );
        return { status: 'valid' as const };
      }

      const failedCount = Number(attempt?.failedCount ?? 0) + 1;
      const lockCount = Number(attempt?.lockCount ?? 0);
      if (failedCount >= MAX_PIN_ATTEMPTS) {
        const nextLockCount = lockCount + 1;
        const lockMs = Math.min(FIRST_PIN_LOCK_MS * 2 ** (nextLockCount - 1), MAX_PIN_LOCK_MS);
        const lockedUntil = new Date(Date.now() + lockMs);
        await manager.query(
          `UPDATE terminal_staff_pin_attempt
              SET "failedCount" = 0, "lockCount" = $3, "lockedUntil" = $4, "updatedAt" = now()
            WHERE "tenantId" = $1 AND "staffId" = $2`,
          [terminal.tenantId, staffId, nextLockCount, lockedUntil],
        );
        return { status: 'locked' as const, remainingMs: lockMs };
      }
      await manager.query(
        `UPDATE terminal_staff_pin_attempt
            SET "failedCount" = $3, "lockedUntil" = NULL, "updatedAt" = now()
          WHERE "tenantId" = $1 AND "staffId" = $2`,
        [terminal.tenantId, staffId, failedCount],
      );
      return { status: 'invalid' as const };
    });
    if (outcome.status === 'locked') {
      const minutes = Math.max(1, Math.ceil(outcome.remainingMs / 60_000));
      throw new HttpException(`Too many incorrect PIN attempts. Try again in ${minutes} minute(s).`, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (outcome.status === 'invalid') throw new UnauthorizedException('Staff PIN is incorrect or unavailable');
    const role = snapshot.roles.find((item) => item.role === member.role);
    if (!role?.permissions.includes(Permission.ORDER_TAKE) || !role.permissions.includes(Permission.PAYMENT_TAKE)) {
      throw new ForbiddenException('This staff role cannot take and pay for orders');
    }
    return { staffId: member.id, displayName: member.displayName, role: member.role };
  }
}

const MAX_PIN_ATTEMPTS = 5;
const FIRST_PIN_LOCK_MS = 5 * 60_000;
const MAX_PIN_LOCK_MS = 60 * 60_000;
