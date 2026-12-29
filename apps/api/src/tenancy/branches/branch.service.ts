import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BranchEntity } from '../entities/branch.entity.js';
import { TaxProfileEntity } from '../entities/tax-profile.entity.js';
import type { TenantContext } from '../context/tenant-context.js';
import { assertBranchAccess } from '../context/roles.js';
import { isUniqueViolation } from '../db-errors.js';
import { defaultInvoiceSeriesCode } from '@dineflow/validation';
import type { CreateBranchDto, UpdateBranchDto } from './branch.dto.js';
import { PlanLimitsService } from '../../platform/plan-limits.service.js';

@Injectable()
export class BranchService {
  constructor(
    @InjectRepository(BranchEntity)
    private readonly repo: Repository<BranchEntity>,
    @InjectRepository(TaxProfileEntity)
    private readonly taxProfileRepo: Repository<TaxProfileEntity>,
    private readonly limits: PlanLimitsService,
  ) {}

  /** Branch-limited staff only see their own branch. */
  list(ctx: TenantContext): Promise<BranchEntity[]> {
    return this.repo.find({
      where: ctx.branchId ? { tenantId: ctx.tenantId, id: ctx.branchId } : { tenantId: ctx.tenantId },
      order: { code: 'ASC' },
    });
  }

  async get(ctx: TenantContext, id: string): Promise<BranchEntity> {
    assertBranchAccess(ctx, id);
    const branch = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }
    return branch;
  }

  async create(ctx: TenantContext, dto: CreateBranchDto): Promise<BranchEntity> {
    await this.assertTaxProfile(ctx, dto.taxProfileId);
    await this.limits.assertCanAddBranch(ctx.tenantId);
    const branch = this.repo.create({
      tenantId: ctx.tenantId,
      name: dto.name.trim(),
      code: dto.code,
      invoiceSeriesCode: dto.invoiceSeriesCode ?? defaultInvoiceSeriesCode(dto.code),
      address: dto.address.trim(),
      phone: dto.phone ?? null,
      timeZone: dto.timeZone ?? null,
      taxProfileId: dto.taxProfileId,
      serviceChargeBp: dto.serviceChargeBp ?? 0,
      serviceChargeChannels: dto.serviceChargeChannels ?? ['DINE_IN'],
      active: true,
    });
    try {
      return await this.repo.save(branch);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'That branch code, or that invoice series code, is already used in this tenant',
        );
      }
      throw error;
    }
  }

  async update(ctx: TenantContext, id: string, dto: UpdateBranchDto): Promise<BranchEntity> {
    const branch = await this.get(ctx, id);
    if (dto.taxProfileId) {
      await this.assertTaxProfile(ctx, dto.taxProfileId);
    }
    if (dto.active === true && !branch.active) {
      // Switching a branch back on counts like adding one.
      await this.limits.assertCanAddBranch(ctx.tenantId);
    }
    Object.assign(branch, {
      ...(dto.name !== undefined && { name: dto.name.trim() }),
      ...(dto.address !== undefined && { address: dto.address.trim() }),
      ...(dto.phone !== undefined && { phone: dto.phone }),
      ...(dto.timeZone !== undefined && { timeZone: dto.timeZone }),
      ...(dto.taxProfileId !== undefined && { taxProfileId: dto.taxProfileId }),
      ...(dto.serviceChargeBp !== undefined && { serviceChargeBp: dto.serviceChargeBp }),
      ...(dto.serviceChargeChannels !== undefined && { serviceChargeChannels: dto.serviceChargeChannels }),
      ...(dto.active !== undefined && { active: dto.active }),
    });
    return this.repo.save(branch);
  }

  /** The tax profile must exist and belong to the same tenant. */
  private async assertTaxProfile(ctx: TenantContext, taxProfileId: string): Promise<void> {
    const exists = await this.taxProfileRepo.exists({
      where: { id: taxProfileId, tenantId: ctx.tenantId },
    });
    if (!exists) {
      throw new BadRequestException('taxProfileId does not belong to this tenant');
    }
  }
}
