import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FilingPeriod } from '@dineflow/shared-types';
import { isValidTaxId, normalizeTaxId, TAX_ID_RULES } from '@dineflow/validation';
import { TaxProfileEntity } from '../entities/tax-profile.entity.js';
import { TenantEntity } from '../entities/tenant.entity.js';
import type { TenantContext } from '../context/tenant-context.js';
import { isUniqueViolation } from '../db-errors.js';
import type { CreateTaxProfileDto, UpdateTaxProfileDto } from './tax-profile.dto.js';

@Injectable()
export class TaxProfileService {
  constructor(
    @InjectRepository(TaxProfileEntity)
    private readonly repo: Repository<TaxProfileEntity>,
    @InjectRepository(TenantEntity)
    private readonly tenantRepo: Repository<TenantEntity>,
  ) {}

  list(ctx: TenantContext): Promise<TaxProfileEntity[]> {
    return this.repo.find({ where: { tenantId: ctx.tenantId }, order: { createdAt: 'ASC' } });
  }

  async get(ctx: TenantContext, id: string): Promise<TaxProfileEntity> {
    const profile = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!profile) {
      throw new NotFoundException('Tax profile not found');
    }
    return profile;
  }

  async create(ctx: TenantContext, dto: CreateTaxProfileDto): Promise<TaxProfileEntity> {
    const fields = await this.checkFields(ctx, dto, null);
    const profile = this.repo.create({
      ...fields,
      tenantId: ctx.tenantId,
      filingPeriod: dto.filingPeriod ?? FilingPeriod.MONTHLY,
    });
    return this.save(profile);
  }

  async update(ctx: TenantContext, id: string, dto: UpdateTaxProfileDto): Promise<TaxProfileEntity> {
    const profile = await this.get(ctx, id);
    const fields = await this.checkFields(ctx, dto, profile);
    Object.assign(profile, fields);
    if (dto.filingPeriod) {
      profile.filingPeriod = dto.filingPeriod;
    }
    return this.save(profile);
  }

  /**
   * Validates the fields that depend on each other and on the tenant's
   * country: the TIN format, and that a VAT-registered profile has a TIN.
   */
  private async checkFields(
    ctx: TenantContext,
    dto: UpdateTaxProfileDto,
    existing: TaxProfileEntity | null,
  ) {
    const tenant = await this.tenantRepo.findOneOrFail({ where: { id: ctx.tenantId } });
    const tin = dto.tin === undefined ? existing?.tin ?? null : dto.tin ? normalizeTaxId(dto.tin) : null;
    const vatRegistered = dto.vatRegistered ?? existing?.vatRegistered ?? false;

    if (tin && !isValidTaxId(tenant.countryCode, tin)) {
      const rule = TAX_ID_RULES[tenant.countryCode];
      throw new BadRequestException(rule ? `Invalid TIN. ${rule.description}.` : 'Invalid TIN');
    }
    if (vatRegistered && !tin) {
      throw new BadRequestException('A VAT-registered tax profile needs a TIN');
    }

    return {
      legalName: dto.legalName?.trim() ?? existing?.legalName,
      registeredAddress: dto.registeredAddress?.trim() ?? existing?.registeredAddress,
      tin,
      vatRegistered,
      vatNumber: dto.vatNumber === undefined ? existing?.vatNumber ?? null : dto.vatNumber,
      vatRegistrationDate:
        dto.vatRegistrationDate === undefined
          ? existing?.vatRegistrationDate ?? null
          : dto.vatRegistrationDate,
    };
  }

  private async save(profile: TaxProfileEntity): Promise<TaxProfileEntity> {
    try {
      return await this.repo.save(profile);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Another tax profile in this tenant already uses this TIN');
      }
      throw error;
    }
  }
}
