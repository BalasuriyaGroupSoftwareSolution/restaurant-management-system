import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, type ExecutionContext } from '@nestjs/common';
import { AdaptiveCaptchaGuard } from './adaptive-captcha.guard.js';
import { CaptchaService } from '../../captcha/captcha.service.js';
import { AuthService } from '../auth.service.js';

describe('AdaptiveCaptchaGuard', () => {
  let guard: AdaptiveCaptchaGuard;
  let mockCaptchaService: {
    isCaptchaEnabled: ReturnType<typeof vi.fn>;
    verifyToken: ReturnType<typeof vi.fn>;
  };
  let mockAuthService: {
    isCaptchaRequiredForLogin: ReturnType<typeof vi.fn>;
  };

  const createMockContext = (
    body: Record<string, unknown> = {},
    headers: Record<string, string> = {},
  ): ExecutionContext => {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          body,
          headers,
          query: {},
          socket: { remoteAddress: '127.0.0.1' },
        }),
      }),
    } as unknown as ExecutionContext;
  };

  beforeEach(async () => {
    mockCaptchaService = {
      isCaptchaEnabled: vi.fn().mockReturnValue(true),
      verifyToken: vi.fn().mockResolvedValue(true),
    };

    mockAuthService = {
      isCaptchaRequiredForLogin: vi.fn().mockResolvedValue(false),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdaptiveCaptchaGuard,
        { provide: CaptchaService, useValue: mockCaptchaService },
        { provide: AuthService, useValue: mockAuthService },
      ],
    }).compile();

    guard = module.get<AdaptiveCaptchaGuard>(AdaptiveCaptchaGuard);
  });

  it('should allow through if captcha is disabled globally', async () => {
    mockCaptchaService.isCaptchaEnabled.mockReturnValue(false);
    const context = createMockContext({ userEmail: 'user@balasuriya-software.com' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('should allow through without token if failed attempts < threshold', async () => {
    mockAuthService.isCaptchaRequiredForLogin.mockResolvedValue(false);
    const context = createMockContext({ userEmail: 'user@balasuriya-software.com' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(mockCaptchaService.verifyToken).not.toHaveBeenCalled();
  });

  it('should throw BadRequestException if threshold exceeded and token is missing', async () => {
    mockAuthService.isCaptchaRequiredForLogin.mockResolvedValue(true);
    const context = createMockContext({ userEmail: 'user@balasuriya-software.com' });

    await expect(guard.canActivate(context)).rejects.toThrow(BadRequestException);
  });

  it('should verify token if threshold exceeded and token is supplied in body', async () => {
    mockAuthService.isCaptchaRequiredForLogin.mockResolvedValue(true);
    const context = createMockContext({
      userEmail: 'user@balasuriya-software.com',
      captchaToken: 'valid-turnstile-token',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(mockCaptchaService.verifyToken).toHaveBeenCalledWith(
      'valid-turnstile-token',
      '127.0.0.1',
    );
  });
});

