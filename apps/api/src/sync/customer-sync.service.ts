import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  normalizeCustomerPhone,
  type CustomerRecord,
} from '@dineflow/shared-types';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';

export interface CustomerInput {
  name: string;
  phone: string;
  deliveryAddress?: string | null;
}

@Injectable()
export class CustomerSyncService {
  constructor(private readonly dataSource: DataSource) {}

  async list(terminal: TerminalEntity): Promise<CustomerRecord[]> {
    const rows = await this.dataSource.getRepository(CustomerEntity).find({
      where: { tenantId: terminal.tenantId },
      order: { name: 'ASC', phoneNormalized: 'ASC' },
    });
    return rows.map(toCustomerRecord);
  }

  async upsert(
    terminal: TerminalEntity,
    input: CustomerInput,
  ): Promise<CustomerRecord> {
    const name = input.name.trim();
    const phone = input.phone.trim();
    if (!name || name.length > 120 || phone.length > 30) {
      throw new BadRequestException(
        'Enter a customer name and valid phone number.',
      );
    }

    const tenant = await this.dataSource
      .getRepository(TenantEntity)
      .findOneByOrFail({ id: terminal.tenantId });
    let phoneNormalized: string;
    try {
      phoneNormalized = normalizeCustomerPhone(phone, tenant.countryCode);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Enter a valid phone number.',
      );
    }

    const repo = this.dataSource.getRepository(CustomerEntity);
    await repo.upsert(
      {
        tenantId: terminal.tenantId,
        name,
        phone,
        phoneNormalized,
        deliveryAddress: input.deliveryAddress?.trim() || null,
      },
      ['tenantId', 'phoneNormalized'],
    );
    return toCustomerRecord(
      await repo.findOneByOrFail({
        tenantId: terminal.tenantId,
        phoneNormalized,
      }),
    );
  }
}

function toCustomerRecord(row: CustomerEntity): CustomerRecord {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    phoneNormalized: row.phoneNormalized,
    deliveryAddress: row.deliveryAddress,
    updatedAt: row.updatedAt.toISOString(),
  };
}
