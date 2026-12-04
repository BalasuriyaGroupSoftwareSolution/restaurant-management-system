import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaxPackRegistry, type CountryTaxPack, type TaxCategory } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenantEntity } from '../../tenancy/entities/tenant.entity.js';

/** Every country DineFlow supports. Add a country by writing its pack and registering it here. */
export const TAX_PACKS = new TaxPackRegistry().register(SRI_LANKA_PACK);

@Injectable()
export class TaxPackService {
  constructor(
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
  ) {}

  async packForTenant(tenantId: string): Promise<CountryTaxPack> {
    const tenant = await this.tenants.findOneOrFail({ where: { id: tenantId } });
    const pack = TAX_PACKS.get(tenant.countryCode);
    if (!pack) {
      throw new BadRequestException(
        `DineFlow has no tax rules for ${tenant.countryCode} yet, so menu items cannot be priced`,
      );
    }
    return pack;
  }

  /** Checks a tax category and unit against the tenant's country pack. */
  async assertTaxFields(tenantId: string, taxCategory?: TaxCategory, unitCode?: string): Promise<void> {
    if (taxCategory === undefined && unitCode === undefined) return;
    const pack = await this.packForTenant(tenantId);
    if (taxCategory !== undefined && !pack.categories.some((c) => c.category === taxCategory)) {
      throw new BadRequestException(`Tax category ${taxCategory} is not used in ${pack.countryCode}`);
    }
    if (unitCode !== undefined && !pack.units.some((u) => u.code === unitCode)) {
      throw new BadRequestException(
        `Unit ${unitCode} is not known. Use one of: ${pack.units.map((u) => u.code).join(', ')}`,
      );
    }
  }
}
