import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { normalizeCustomerPhone } from '@dineflow/shared-types';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CustomerSyncService } from './customer-sync.service.js';

describe('customer phone normalization', () => {
  it('matches formatted local and international Sri Lankan numbers', () => {
    expect(normalizeCustomerPhone('077 123 4567', 'LK')).toBe('0771234567');
    expect(normalizeCustomerPhone('+94 (77) 123-4567', 'LK')).toBe(
      '0771234567',
    );
    expect(normalizeCustomerPhone('0094 77 123 4567', 'LK')).toBe('0771234567');
  });

  it('rejects numbers outside the supported length', () => {
    expect(() => normalizeCustomerPhone('123', 'LK')).toThrow(
      'Enter a valid phone number.',
    );
  });
});

describe('CustomerSyncService', () => {
  it('upserts by tenant and normalized phone', async () => {
    const customer = Object.assign(new CustomerEntity(), {
      id: 'customer0001',
      name: 'Saman Perera',
      phone: '+94 77 123 4567',
      phoneNormalized: '0771234567',
      deliveryAddress: '5 Lake Road',
      updatedAt: new Date('2026-12-11T00:00:00.000Z'),
    });
    const customerRepo = {
      upsert: vi.fn().mockResolvedValue(undefined),
      findOneByOrFail: vi.fn().mockResolvedValue(customer),
      find: vi.fn(),
    };
    const tenantRepo = {
      findOneByOrFail: vi.fn().mockResolvedValue({ countryCode: 'LK' }),
    };
    const dataSource = {
      getRepository: vi.fn((entity) =>
        entity === CustomerEntity ? customerRepo : tenantRepo,
      ),
    } as unknown as DataSource;
    const service = new CustomerSyncService(dataSource);
    const terminal = { tenantId: 'tenant00001' } as TerminalEntity;

    await expect(
      service.upsert(terminal, {
        name: ' Saman Perera ',
        phone: '+94 77 123 4567',
        deliveryAddress: ' 5 Lake Road ',
      }),
    ).resolves.toMatchObject({
      id: 'customer0001',
      name: 'Saman Perera',
      phoneNormalized: '0771234567',
      deliveryAddress: '5 Lake Road',
    });
    expect(customerRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: terminal.tenantId,
        phoneNormalized: '0771234567',
      }),
      ['tenantId', 'phoneNormalized'],
    );
  });

  it('rejects empty names before writing', async () => {
    const customerRepo = { upsert: vi.fn() };
    const dataSource = {
      getRepository: vi.fn(() => customerRepo),
    } as unknown as DataSource;
    const service = new CustomerSyncService(dataSource);

    await expect(
      service.upsert({ tenantId: 'tenant00001' } as TerminalEntity, {
        name: ' ',
        phone: '0771234567',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(customerRepo.upsert).not.toHaveBeenCalled();
  });
});
