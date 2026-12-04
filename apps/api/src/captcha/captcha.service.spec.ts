import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { CaptchaService } from './captcha.service.js';
import { ENV_KEYS } from '../config/env.keys.js';

describe('CaptchaService', () => {
  let service: CaptchaService;
  let configMap: Record<string, string>;

  beforeEach(async () => {
    configMap = {
      [ENV_KEYS.CAPTCHA_ENABLED]: 'false',
      [ENV_KEYS.CAPTCHA_SECRET_KEY]: 'test-secret-key',
      [ENV_KEYS.CAPTCHA_SITE_KEY]: 'test-site-key',
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CaptchaService,
        {
          provide: ConfigService,
          useValue: {
            get: vi.fn((key: string) => configMap[key]),
          },
        },
      ],
    }).compile();

    service = module.get<CaptchaService>(CaptchaService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return true when captcha is disabled', async () => {
    expect(service.isCaptchaEnabled()).toBe(false);
    const result = await service.verifyToken(undefined);
    expect(result).toBe(true);
  });

  describe('when captcha is enabled', () => {
    beforeEach(async () => {
      configMap[ENV_KEYS.CAPTCHA_ENABLED] = 'true';
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CaptchaService,
          {
            provide: ConfigService,
            useValue: {
              get: vi.fn((key: string) => configMap[key]),
            },
          },
        ],
      }).compile();

      service = module.get<CaptchaService>(CaptchaService);
    });

    it('should throw BadRequestException if token is missing', async () => {
      await expect(service.verifyToken('')).rejects.toThrow(BadRequestException);
      await expect(service.verifyToken(undefined)).rejects.toThrow(BadRequestException);
    });

    it('should return true on successful Cloudflare Turnstile response', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const result = await service.verifyToken('valid-turnstile-token', '127.0.0.1');
      expect(result).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should throw BadRequestException on failed verification response', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }),
      });
      vi.stubGlobal('fetch', mockFetch);

      await expect(service.verifyToken('invalid-token')).rejects.toThrow(BadRequestException);
    });
  });
});
