import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import { UserService } from '../user-domain/user/user.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { OriginCookieService } from './origin-cookie.service.js';
import { AppLogger } from '../logger/app-logger.service.js';
import { UrlBuilderService } from '../routing/url-builder.service.js';
import { EmailService } from '../email/email.service.js';
import { AuthProvider } from './enums/auth-provider.enum.js';
import { AccountStatus } from '../user-domain/user/enums/account-status.enum.js';

describe('AuthService - OAuth Nonce & Adaptive Captcha', () => {
  let service: AuthService;
  let cacheStore: Map<string, unknown>;
  let mockCache: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  };
  let mockUserService: {
    findByEmail: ReturnType<typeof vi.fn>;
    findOrCreateOAuthUser: ReturnType<typeof vi.fn>;
    updateRefreshTokenHash: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    cacheStore = new Map();
    mockCache = {
      get: vi.fn((key: string) => Promise.resolve(cacheStore.get(key))),
      set: vi.fn((key: string, val: unknown) => {
        cacheStore.set(key, val);
        return Promise.resolve();
      }),
      del: vi.fn((key: string) => {
        cacheStore.delete(key);
        return Promise.resolve();
      }),
    };

    mockUserService = {
      findByEmail: vi.fn(),
      findOrCreateOAuthUser: vi.fn().mockResolvedValue({
        id: 'user-uuid-1',
        email: 'developer@balasuriya-software.com',
        status: AccountStatus.Active,
      }),
      updateRefreshTokenHash: vi.fn().mockResolvedValue(undefined),
    };

    const mockConfigService = {
      get: vi.fn().mockReturnValue('15m'),
      getOrThrow: vi.fn((key: string) => {
        if (key.includes('EXPIRES_IN')) return '15m';
        return 'secret';
      }),
    };

    const mockCryptoService = {
      generateUuid: vi.fn().mockReturnValue('test-nonce-1234'),
      encodeBase64Url: vi.fn((obj: unknown) =>
        Buffer.from(JSON.stringify(obj)).toString('base64url'),
      ),
      decodeBase64Url: vi.fn((str?: string) => {
        if (!str) return null;
        try {
          return JSON.parse(Buffer.from(str, 'base64url').toString('utf-8'));
        } catch {
          return null;
        }
      }),
      hashToken: vi.fn().mockReturnValue('hashed_token'),
    };

    const mockOriginCookieService = {
      setAuthCookies: vi.fn(),
      clearAuthCookies: vi.fn(),
    };

    const mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
      log: vi.fn(),
    };

    const mockUrlBuilderService = {
      getBaseUrl: vi.fn().mockReturnValue('https://portal.balasuriya-software.com'),
      getOAuthLoginUrl: vi.fn().mockReturnValue('https://portal.balasuriya-software.com/auth/login'),
      getOAuthCallbackUrl: vi.fn().mockReturnValue('https://portal.balasuriya-software.com/dashboard?status=success'),
    };

    const mockEmailService = {
      send: vi.fn().mockResolvedValue(undefined),
      sendDirect: vi.fn().mockResolvedValue(undefined),
    };

    const mockJwtService = {
      signAsync: vi.fn().mockResolvedValue('jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: mockUserService },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: CryptoService, useValue: mockCryptoService },
        { provide: OriginCookieService, useValue: mockOriginCookieService },
        { provide: AppLogger, useValue: mockLogger },
        { provide: UrlBuilderService, useValue: mockUrlBuilderService },
        { provide: EmailService, useValue: mockEmailService },
        { provide: CACHE_MANAGER, useValue: mockCache },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('OAuth State Nonce Protection', () => {
    it('should generate state and store nonce in cache', () => {
      const state = service.generateOAuthState(
        'https://portal.balasuriya-software.com',
        '/dashboard',
      );

      expect(state).toBeDefined();
      expect(mockCache.set).toHaveBeenCalledWith(
        'auth:oauth:nonce:test-nonce-1234',
        true,
        300000,
      );
    });

    it('should reject callback if state nonce is missing or unverified', async () => {
      const req = { ip: '127.0.0.1', headers: {} } as any;
      const res = { setHeader: vi.fn() } as any;

      await expect(
        service.handleOAuthCallback(
          {
            provider: AuthProvider.Google,
            providerId: 'google-1',
            email: 'user@balasuriya-software.com',
            firstName: 'Dev',
            lastName: 'User',
          },
          req,
          res,
          'invalid-state',
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should accept callback with valid nonce, consume nonce, and reject subsequent replay', async () => {
      // 1. Generate state and store nonce in cache
      const state = service.generateOAuthState(
        'https://portal.balasuriya-software.com',
        '/dashboard',
      );
      cacheStore.set('auth:oauth:nonce:test-nonce-1234', true);

      const req = { ip: '127.0.0.1', headers: {} } as any;
      const res = { setHeader: vi.fn() } as any;

      // 2. First execution succeeds
      const redirectUrl = await service.handleOAuthCallback(
        {
          provider: AuthProvider.Google,
          providerId: 'google-1',
          email: 'user@balasuriya-software.com',
          firstName: 'Dev',
          lastName: 'User',
        },
        req,
        res,
        state,
      );

      expect(redirectUrl).toContain('https://portal.balasuriya-software.com/dashboard');
      expect(mockCache.del).toHaveBeenCalledWith('auth:oauth:nonce:test-nonce-1234');

      // 3. Replay with the same state is rejected because nonce was deleted
      await expect(
        service.handleOAuthCallback(
          {
            provider: AuthProvider.Google,
            providerId: 'google-1',
            email: 'user@balasuriya-software.com',
            firstName: 'Dev',
            lastName: 'User',
          },
          req,
          res,
          state,
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Adaptive Captcha Threshold', () => {
    it('should not require captcha when failed login count is below 3', async () => {
      cacheStore.set('auth:login-fail:user@balasuriya-software.com:127.0.0.1', 2);
      const isRequired = await service.isCaptchaRequiredForLogin(
        'user@balasuriya-software.com',
        '127.0.0.1',
      );
      expect(isRequired).toBe(false);
    });

    it('should require captcha when failed login count reaches 3 or more', async () => {
      cacheStore.set('auth:login-fail:user@balasuriya-software.com:127.0.0.1', 3);
      const isRequired = await service.isCaptchaRequiredForLogin(
        'user@balasuriya-software.com',
        '127.0.0.1',
      );
      expect(isRequired).toBe(true);
    });
  });
});
