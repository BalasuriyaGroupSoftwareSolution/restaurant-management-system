import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffRole } from '@dineflow/shared-types';
import { CryptoService } from '../../crypto/crypto.service.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';
import { BranchEntity } from '../entities/branch.entity.js';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import type { TenantContext } from '../context/tenant-context.js';
import { assertBranchAccess, assertCanGrantRole, roleRank } from '../context/roles.js';
import { isUniqueViolation } from '../db-errors.js';
import type { CreateStaffDto, UpdateStaffDto } from './staff.dto.js';

@Injectable()
export class StaffService {
  constructor(
    private readonly crypto: CryptoService,
    @InjectRepository(StaffMemberEntity)
    private readonly repo: Repository<StaffMemberEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  list(ctx: TenantContext): Promise<StaffMemberEntity[]> {
    return this.repo.find({
      where: ctx.branchId
        ? [
            { tenantId: ctx.tenantId, branchId: ctx.branchId },
            { tenantId: ctx.tenantId, id: ctx.staffMemberId },
          ]
        : { tenantId: ctx.tenantId },
      order: { displayName: 'ASC' },
    });
  }

  async get(ctx: TenantContext, id: string): Promise<StaffMemberEntity> {
    const member = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!member) {
      throw new NotFoundException('Staff member not found');
    }
    if (member.branchId) {
      assertBranchAccess(ctx, member.branchId);
    } else if (ctx.branchId) {
      // A branch-limited manager cannot see tenant-wide staff, except themselves.
      if (member.id !== ctx.staffMemberId) throw new ForbiddenException('You do not have access to this staff member');
    }
    return member;
  }

  async create(ctx: TenantContext, dto: CreateStaffDto): Promise<StaffMemberEntity> {
    assertCanGrantRole(ctx, dto.role);
    const branchId = await this.resolveBranch(ctx, dto.branchId ?? null);

    let userId: string | null = null;
    if (dto.userEmail) {
      const user = await this.userRepo.findOne({ where: { email: dto.userEmail.toLowerCase() } });
      if (!user) {
        throw new BadRequestException('No DineFlow account uses that email. Ask them to sign up first.');
      }
      userId = user.id;
    }

    const member = this.repo.create({
      tenantId: ctx.tenantId,
      userId,
      displayName: dto.displayName.trim(),
      role: dto.role,
      branchId,
      active: true,
    });
    try {
      return await this.repo.save(member);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('That account is already a staff member of this tenant');
      }
      throw error;
    }
  }

  async update(ctx: TenantContext, id: string, dto: UpdateStaffDto): Promise<StaffMemberEntity> {
    const member = await this.get(ctx, id);
    this.assertCanManage(ctx, member);

    if (dto.role !== undefined) {
      assertCanGrantRole(ctx, dto.role);
    }
    if (dto.branchId !== undefined) {
      member.branchId = await this.resolveBranch(ctx, dto.branchId);
    }
    if (member.id === ctx.staffMemberId && (dto.active === false || dto.role !== undefined)) {
      throw new BadRequestException('You cannot change your own role or deactivate yourself');
    }
    if (member.role === StaffRole.OWNER && (dto.active === false || (dto.role && dto.role !== StaffRole.OWNER))) {
      await this.assertAnotherOwner(ctx);
    }

    if (dto.displayName !== undefined) member.displayName = dto.displayName.trim();
    if (dto.role !== undefined) member.role = dto.role;
    if (dto.active !== undefined) member.active = dto.active;
    return this.repo.save(member);
  }

  /** Sets the POS PIN. Stored as a bcrypt hash; the PIN itself is never stored or returned. */
  async setPin(ctx: TenantContext, id: string, pin: string): Promise<void> {
    const member = await this.get(ctx, id);
    if (member.id !== ctx.staffMemberId) {
      this.assertCanManage(ctx, member);
    }
    member.pinHash = await this.crypto.hash(pin);
    member.pinUpdatedAt = new Date();
    await this.repo.save(member);
  }

  /** You can only manage people whose role is below yours (owners can manage anyone). */
  private assertCanManage(ctx: TenantContext, member: StaffMemberEntity): void {
    if (member.id === ctx.staffMemberId) return;
    if (ctx.role !== StaffRole.OWNER && roleRank(member.role) >= roleRank(ctx.role)) {
      throw new ForbiddenException(`A ${ctx.role} cannot change a ${member.role}`);
    }
  }

  private async resolveBranch(ctx: TenantContext, branchId: string | null): Promise<string | null> {
    if (branchId === null) {
      if (ctx.branchId) {
        throw new ForbiddenException('You can only add staff to your own branch');
      }
      return null;
    }
    assertBranchAccess(ctx, branchId);
    const exists = await this.branchRepo.exists({ where: { id: branchId, tenantId: ctx.tenantId } });
    if (!exists) {
      throw new BadRequestException('branchId does not belong to this tenant');
    }
    return branchId;
  }

  private async assertAnotherOwner(ctx: TenantContext): Promise<void> {
    const owners = await this.repo.count({
      where: { tenantId: ctx.tenantId, role: StaffRole.OWNER, active: true },
    });
    if (owners <= 1) {
      throw new BadRequestException('A tenant must keep at least one active owner');
    }
  }
}
