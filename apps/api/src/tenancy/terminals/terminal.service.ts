import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomInt } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { TenantStatus, TerminalStatus, type TerminalPairingResult } from '@dineflow/shared-types';
import { CryptoService } from '../../crypto/crypto.service.js';
import { BranchEntity } from '../entities/branch.entity.js';
import { TenantEntity } from '../entities/tenant.entity.js';
import { TerminalEntity } from '../entities/terminal.entity.js';
import type { TenantContext } from '../context/tenant-context.js';
import { assertBranchAccess } from '../context/roles.js';
import { isUniqueViolation } from '../db-errors.js';
import type { CreateTerminalDto, PairTerminalDto } from './terminal.dto.js';
import { PlanLimitsService } from '../../platform/plan-limits.service.js';

/** No 0/O or 1/I, so codes read aloud over the phone are not mistyped. */
const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_CODE_LENGTH = 8;
export const PAIRING_CODE_TTL_MS = 15 * 60 * 1000;
/** Do not write lastSeenAt more often than this per terminal. */
const LAST_SEEN_WRITE_INTERVAL_MS = 60 * 1000;

@Injectable()
export class TerminalService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly crypto: CryptoService,
    @InjectRepository(TerminalEntity)
    private readonly repo: Repository<TerminalEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly limits: PlanLimitsService,
  ) {}

  list(ctx: TenantContext, branchId?: string): Promise<TerminalEntity[]> {
    const scopedBranch = ctx.branchId ?? branchId;
    return this.repo.find({
      where: scopedBranch ? { tenantId: ctx.tenantId, branchId: scopedBranch } : { tenantId: ctx.tenantId },
      order: { code: 'ASC' },
    });
  }

  async get(ctx: TenantContext, id: string): Promise<TerminalEntity> {
    const terminal = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!terminal) {
      throw new NotFoundException('Terminal not found');
    }
    assertBranchAccess(ctx, terminal.branchId);
    return terminal;
  }

  async create(ctx: TenantContext, dto: CreateTerminalDto): Promise<TerminalEntity> {
    assertBranchAccess(ctx, dto.branchId);
    const branch = await this.branchRepo.findOne({ where: { id: dto.branchId, tenantId: ctx.tenantId } });
    if (!branch) {
      throw new BadRequestException('branchId does not belong to this tenant');
    }
    if (!branch.active) {
      throw new BadRequestException('Cannot add a terminal to an inactive branch');
    }
    await this.limits.assertCanAddTerminal(ctx.tenantId);

    const terminal = this.repo.create({
      tenantId: ctx.tenantId,
      branchId: branch.id,
      name: dto.name.trim(),
      code: dto.code,
      status: TerminalStatus.UNPAIRED,
    });
    try {
      return await this.repo.save(terminal);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(`Terminal code ${dto.code} is already used in this branch`);
      }
      throw error;
    }
  }

  async rename(ctx: TenantContext, id: string, name: string): Promise<TerminalEntity> {
    const terminal = await this.get(ctx, id);
    terminal.name = name.trim();
    return this.repo.save(terminal);
  }

  /**
   * Makes a one-time code the manager types into the POS. Issuing a new code
   * for an active terminal is how a replacement PC takes over a till: the old
   * device secret stops working when the new device pairs.
   */
  async issuePairingCode(ctx: TenantContext, id: string): Promise<{ pairingCode: string; expiresAt: Date }> {
    const terminal = await this.get(ctx, id);
    if (isDeactivated(terminal.status)) {
      throw new BadRequestException('This terminal is disabled or lost. Create a new terminal instead.');
    }
    const pairingCode = generatePairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS);
    terminal.pairingCodeHash = this.crypto.hashToken(pairingCode);
    terminal.pairingCodeExpiresAt = expiresAt;
    await this.repo.save(terminal);
    return { pairingCode, expiresAt };
  }

  /** Called by the POS app with the code. Returns the device secret once. */
  async pair(dto: PairTerminalDto): Promise<TerminalPairingResult> {
    const codeHash = this.crypto.hashToken(dto.pairingCode);

    return this.dataSource.transaction(async (manager) => {
      const terminal = await manager.findOne(TerminalEntity, {
        where: { pairingCodeHash: codeHash },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !terminal ||
        isDeactivated(terminal.status) ||
        !terminal.pairingCodeExpiresAt ||
        terminal.pairingCodeExpiresAt.getTime() < Date.now()
      ) {
        throw new UnauthorizedException('Pairing code is wrong or has expired');
      }
      const tenant = await manager.findOneOrFail(TenantEntity, { where: { id: terminal.tenantId } });
      if (tenant.status !== TenantStatus.ACTIVE) {
        throw new ForbiddenException('This tenant is suspended');
      }

      const deviceSecret = randomBytes(32).toString('base64url');
      terminal.deviceSecretHash = this.crypto.hashToken(deviceSecret);
      terminal.pairingCodeHash = null;
      terminal.pairingCodeExpiresAt = null;
      terminal.status = TerminalStatus.ACTIVE;
      terminal.pairedAt = new Date();
      terminal.deviceLabel = dto.deviceLabel?.trim() || null;
      await manager.save(terminal);

      return {
        terminalId: terminal.id,
        tenantId: terminal.tenantId,
        branchId: terminal.branchId,
        terminalCode: terminal.code,
        deviceSecret,
      };
    });
  }

  /**
   * Takes a terminal out of service: DISABLED (for example replaced) or LOST
   * (lost or stolen). Either way its device secret stops working at once.
   * A lost terminal can still be marked lost after it was disabled.
   */
  async deactivate(
    ctx: TenantContext,
    id: string,
    status: typeof TerminalStatus.DISABLED | typeof TerminalStatus.LOST,
    reason?: string,
  ): Promise<TerminalEntity> {
    const terminal = await this.get(ctx, id);
    if (terminal.status === TerminalStatus.LOST) {
      throw new BadRequestException('This terminal is already reported lost');
    }
    if (terminal.status === status) {
      return terminal;
    }
    terminal.status = status;
    terminal.deviceSecretHash = null;
    terminal.pairingCodeHash = null;
    terminal.pairingCodeExpiresAt = null;
    terminal.deactivatedAt = new Date();
    terminal.deactivationReason = reason?.trim() || null;
    return this.repo.save(terminal);
  }

  /**
   * Checks a `Device <terminalId>.<secret>` credential. Returns the terminal and
   * whether its tenant is active, or null when the credential is wrong or the
   * terminal is disabled or lost.
   */
  async authenticateDevice(terminalId: string, secret: string): Promise<{ terminal: TerminalEntity; tenantActive: boolean } | null> {
    const terminal = await this.repo.findOne({ where: { id: terminalId } });
    if (
      !terminal ||
      terminal.status !== TerminalStatus.ACTIVE ||
      !terminal.deviceSecretHash ||
      !this.crypto.compareTokenHash(secret, terminal.deviceSecretHash)
    ) {
      return null;
    }
    const tenant = await this.dataSource
      .getRepository(TenantEntity)
      .findOne({ where: { id: terminal.tenantId } });
    if (!tenant) {
      return null;
    }

    const now = Date.now();
    if (!terminal.lastSeenAt || now - terminal.lastSeenAt.getTime() > LAST_SEEN_WRITE_INTERVAL_MS) {
      terminal.lastSeenAt = new Date(now);
      await this.repo.update({ id: terminal.id }, { lastSeenAt: terminal.lastSeenAt });
    }
    // Stage 13: a suspended restaurant's till is still a valid till. It may check
    // in and read (so it keeps selling offline); only uploads are refused (@DeviceWrite).
    // Answering 401 here would make the till think it was disabled and stop selling.
    return { terminal, tenantActive: tenant.status === TenantStatus.ACTIVE };
  }

  /** Records the POS desktop version reported on check-in when it changes. */
  async recordAppVersion(terminal: TerminalEntity, rawVersion?: string): Promise<TerminalEntity> {
    const version = rawVersion?.trim().slice(0, 32) || null;
    if (version && version !== terminal.appVersion) {
      terminal.appVersion = version;
      await this.repo.update({ id: terminal.id }, { appVersion: version });
    }
    return terminal;
  }
}

export function generatePairingCode(): string {
  let code = '';
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    code += PAIRING_ALPHABET[randomInt(PAIRING_ALPHABET.length)];
  }
  return code;
}

function isDeactivated(status: TerminalStatus): boolean {
  return status === TerminalStatus.DISABLED || status === TerminalStatus.LOST;
}
