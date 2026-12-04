import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { StaffRole, TenantStatus } from '@dineflow/shared-types';
import { slugify } from '@dineflow/validation';
import { TenantEntity } from '../entities/tenant.entity.js';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';
import type { CreateTenantDto } from './tenant.dto.js';

export interface TenantMembership {
  tenant: TenantEntity;
  staffMemberId: string;
  role: StaffRole;
  branchId: string | null;
}

@Injectable()
export class TenantService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(StaffMemberEntity)
    private readonly staffRepo: Repository<StaffMemberEntity>,
  ) {}

  /** Creates a tenant and makes the creating user its OWNER, in one transaction. */
  async create(userId: string, dto: CreateTenantDto): Promise<TenantMembership> {
    const slug = dto.slug ?? slugify(dto.name);

    return this.dataSource.transaction(async (manager) => {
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
    });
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
