import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, type EntityManager } from 'typeorm';
import { SignupMode, StaffRole, TenantStatus } from '@dineflow/shared-types';
import { slugify } from '@dineflow/validation';
import { TenantEntity } from '../entities/tenant.entity.js';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';
import type { CreateTenantDto } from './tenant.dto.js';
import { PlanEntity } from '../../platform/entities/plan.entity.js';
import { readPlatformSettings } from '../../platform/platform-settings.js';
import { startTrial } from '../../platform/subscription-writer.js';

export interface TenantMembership {
  tenant: TenantEntity;
  staffMemberId: string;
  role: StaffRole;
  branchId: string | null;
}

@Injectable()
export class TenantService {
  private readonly logger = new Logger(TenantService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @InjectRepository(StaffMemberEntity)
    private readonly staffRepo: Repository<StaffMemberEntity>,
  ) {}

  /**
   * Self-service: a signed-up user creates a restaurant and becomes its OWNER.
   * Stage 13: allowed only when PLATFORM_SIGNUP_MODE=trial (the default), and
   * the restaurant starts on a free trial of PLATFORM_TRIAL_PLAN.
   */
  async create(userId: string, dto: CreateTenantDto): Promise<TenantMembership> {
    const settings = readPlatformSettings((key) => this.config.get<string>(key));
    if (settings.signupMode === SignupMode.INVITE) {
      throw new ForbiddenException(
        'New restaurants are set up by Balasuriya Group. Please contact Balasuriya Group to get started.',
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const membership = await this.createWithOwner(manager, userId, dto);
      const plan = await manager.findOne(PlanEntity, { where: { code: settings.trialPlanCode, active: true } });
      if (plan) {
        await startTrial(manager, membership.tenant.id, plan, settings.trialDays, {
          userId,
          reason: 'Restaurant created by its owner (self sign-up)',
        });
      } else {
        this.logger.warn(`Trial plan ${settings.trialPlanCode} not found or inactive: ${membership.tenant.slug} has no subscription`);
      }
      return membership;
    });
  }

  /**
   * Creates a tenant and makes `userId` its OWNER, inside the caller's
   * transaction. Used by self sign-up and by Platform > New restaurant.
   */
  async createWithOwner(manager: EntityManager, userId: string, dto: CreateTenantDto): Promise<TenantMembership> {
    const slug = dto.slug ?? slugify(dto.name);
    const user = await manager.findOne(UserEntity, { where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (await manager.exists(TenantEntity, { where: { slug } })) {
      throw new ConflictException(`The slug "${slug}" is already taken`);
    }

    const tenant = manager.create(TenantEntity, {
      name: dto.name.trim(),
      slug,
      countryCode: dto.countryCode,
      currencyCode: dto.currencyCode,
      timeZone: dto.timeZone,
      status: TenantStatus.ACTIVE,
    });
    await manager.save(tenant);

    const owner = manager.create(StaffMemberEntity, {
      tenantId: tenant.id,
      userId,
      displayName: `${user.firstName} ${user.lastName}`.trim(),
      role: StaffRole.OWNER,
      branchId: null,
      active: true,
    });
    await manager.save(owner);

    return { tenant, staffMemberId: owner.id, role: owner.role, branchId: null };
  }

  /** Every tenant the user is an active staff member of, for the tenant picker. */
  async listForUser(userId: string): Promise<TenantMembership[]> {
    const members = await this.staffRepo.find({
      where: { userId, active: true },
      order: { createdAt: 'ASC' },
    });
    if (members.length === 0) {
      return [];
    }
    const tenants = await this.dataSource.getRepository(TenantEntity).find({
      where: members.map((m) => ({ id: m.tenantId })),
    });
    const byId = new Map(tenants.map((t) => [t.id, t]));
    return members
      .filter((m) => byId.has(m.tenantId))
      .map((m) => ({
        tenant: byId.get(m.tenantId)!,
        staffMemberId: m.id,
        role: m.role,
        branchId: m.branchId,
      }));
  }
}
