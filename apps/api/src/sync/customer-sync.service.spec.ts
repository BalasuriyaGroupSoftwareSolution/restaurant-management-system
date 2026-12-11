import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { normalizeCustomerPhone } from '@dineflow/shared-types';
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
  // Saving by phone, keeping status and giving customer numbers needs PostgreSQL:
  // see test/customers.e2e-spec.ts.

  it('rejects empty names before writing', async () => {
    const customerRepo = { upsert: vi.fn() };
    const dataSource = {
      getRepository: vi.fn(() => customerRepo),
    } as unknown as DataSource;
    const service = new CustomerSyncService(dataSource, {} as never);

    await expect(
      service.upsert({ tenantId: 'tenant00001' } as TerminalEntity, {
        name: ' ',
        phone: '0771234567',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(customerRepo.upsert).not.toHaveBeenCalled();
  });
});
