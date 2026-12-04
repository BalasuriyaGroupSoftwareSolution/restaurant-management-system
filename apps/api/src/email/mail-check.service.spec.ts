import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as dns from 'node:dns/promises';
import { MailCheckService } from './mail-check.service.js';

vi.mock('node:dns/promises', () => {
  return {
    resolveMx: vi.fn(),
    resolve4: vi.fn(),
  };
});

describe('MailCheckService', () => {
  let service: MailCheckService;

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [MailCheckService],
    }).compile();

    service = module.get<MailCheckService>(MailCheckService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should extract domain correctly from email address', () => {
    expect(service.extractDomain('user@gmail.com')).toBe('gmail.com');
    expect(service.extractDomain('USER@GMAIL.COM')).toBe('gmail.com');
    expect(service.extractDomain('outlook.com')).toBe('outlook.com');
    expect(service.extractDomain('invalid-email')).toBeNull();
  });

  it('should instantly validate pre-seeded domains', async () => {
    expect(await service.isDomainDeliverable('test@gmail.com')).toBe(true);
    expect(await service.isDomainDeliverable('test@outlook.com')).toBe(true);
    expect(await service.isDomainDeliverable('test@yahoo.com')).toBe(true);
  });

  it('should reject invalid non-existent domains', async () => {
    vi.mocked(dns.resolveMx).mockRejectedValue(
      Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }),
    );
    vi.mocked(dns.resolve4).mockRejectedValue(
      Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }),
    );

    const isDeliverable = await service.isDomainDeliverable(
      'test@nonexistentdomain9876543210xyz.org',
    );
    expect(isDeliverable).toBe(false);
  });

  it('should resolve deliverability for valid external domains via MX records', async () => {
    vi.mocked(dns.resolveMx).mockResolvedValue([
      { exchange: 'mail.custom-domain.org', priority: 10 },
    ]);

    const isDeliverable = await service.isDomainDeliverable('hello@custom-domain.org');
    expect(isDeliverable).toBe(true);
  });
});
