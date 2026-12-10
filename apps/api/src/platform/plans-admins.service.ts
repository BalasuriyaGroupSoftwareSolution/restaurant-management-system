import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PlatformRole } from '@dineflow/shared-types';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { PlanEntity } from './entities/plan.entity.js';
import { PlatformAdminEntity } from './entities/platform-admin.entity.js';
import type { PlatformActor } from './platform-admin.guard.js';
import type { AddPlatformAdminDto, PlanDto, UpdatePlatformAdminDto } from './platform.dto.js';

/** Platform > Plans and Platform > Admins. */
@Injectable()
export class PlansAdminsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>,
    @InjectRepository(PlatformAdminEntity) private readonly admins: Repository<PlatformAdminEntity>,
  ) {}

  listPlans(): Promise<PlanEntity[]> {
    return this.plans.find({ order: { sortOrder: 'ASC', name: 'ASC' } });
  }

  async createPlan(dto: PlanDto): Promise<PlanEntity> {
    try {
      return await this.plans.save(this.plans.create({ ...dto, name: dto.name.trim(), currencyCode: 'LKR' }));
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`A plan with the code ${dto.code} already exists`);
      throw error;
    }
  }

  /** The code never changes, because settings (PLATFORM_TRIAL_PLAN) refer to it. Price changes apply from the next payment. */
  async updatePlan(id: string, dto: Omit<PlanDto, 'code'>): Promise<PlanEntity> {
    const plan = await this.plans.findOne({ where: { id } });
    if (!plan) throw new NotFoundException('Plan not found');
    Object.assign(plan, { ...dto, name: dto.name.trim() });
    return this.plans.save(plan);
  }

  listAdmins() {
    return this.dataSource.query(
      `SELECT a.id, a."userId", a.role, a.active, a."createdAt", u.email, u."firstName", u."lastName"
         FROM platform_admin a JOIN "user" u ON u.id = a."userId" ORDER BY a.active DESC, u.email`,
    );
  }

  async addAdmin(actor: PlatformActor, dto: AddPlatformAdminDto): Promise<PlatformAdminEntity> {
    const user = await this.dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .where('lower(u.email) = lower(:email)', { email: dto.email.trim() })
      .getOne();
    if (!user) {
      throw new BadRequestException(`No DineFlow account uses ${dto.email}. Ask them to sign up on the website first.`);
    }
    const existing = await this.admins.findOne({ where: { userId: user.id } });
    if (existing) {
      existing.role = dto.role;
      existing.active = true;
      return this.admins.save(existing);
    }
    return this.admins.save(this.admins.create({ userId: user.id, role: dto.role, active: true, createdBy: actor.userId }));
  }

  async updateAdmin(actor: PlatformActor, id: string, dto: UpdatePlatformAdminDto): Promise<PlatformAdminEntity> {
    const admin = await this.admins.findOne({ where: { id } });
    if (!admin) throw new NotFoundException('Platform admin not found');
    if (admin.userId === actor.userId && (dto.active === false || dto.role === PlatformRole.SUPPORT)) {
      // Stops the last SUPER admin locking everyone out by accident.
      throw new BadRequestException('You cannot remove or downgrade yourself. Ask another SUPER admin.');
    }
    if (dto.role !== undefined) admin.role = dto.role;
    if (dto.active !== undefined) admin.active = dto.active;
    return this.admins.save(admin);
  }
}
