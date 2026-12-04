import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { UrlBuilderService } from './url-builder.service.js';
import { ENV_KEYS } from '../config/env.keys.js';

describe('UrlBuilderService (Option 1: DEV_ENTRY_PATHS)', () => {
  describe('Development Mode', () => {
    const createDevService = () => {
      const configMap: Record<string, string> = {
        [ENV_KEYS.NODE_ENV]: 'development',
        [ENV_KEYS.ALLOWED_ORIGINS]:
          'http://localhost:4000,http://127.0.0.1:4000,http://192.168.1.8:4000',
        [ENV_KEYS.DEV_ENTRY_PATHS]: '/_Pages/Website,/_Pages/Portal',
      };

      const mockConfigService = {
        get: (key: string) => configMap[key],
      } as unknown as ConfigService;

      return new UrlBuilderService(mockConfigService);
    };

    it('should build Portal reset password URL preserving LAN IP and devPath', () => {
      const service = createDevService();
      const mockReq = {
        headers: {
          origin: 'http://192.168.1.8:4000',
          referer: 'http://192.168.1.8:4000/_Pages/Portal/forgot-password',
        },
      } as unknown as Request;

      const url = service.getPasswordResetUrl('sample_token', { req: mockReq });
      expect(url).toBe(
        'http://192.168.1.8:4000/_Pages/Portal/reset-password?token=sample_token',
      );
    });

    it('should build Website reset password URL preserving localhost and devPath', () => {
      const service = createDevService();
      const mockReq = {
        headers: {
          origin: 'http://localhost:4000',
          referer: 'http://localhost:4000/_Pages/Website/forgot-password',
        },
      } as unknown as Request;

      const url = service.getPasswordResetUrl('sample_token', { req: mockReq });
      expect(url).toBe(
        'http://localhost:4000/_Pages/Website/reset-password?token=sample_token',
      );
    });

    it('should build OAuth callback and login URLs correctly with devPath', () => {
      const service = createDevService();
      const callbackUrl = service.getOAuthCallbackUrl(
        { origin: 'http://localhost:4000', entryPath: '/_Pages/Website' },
        { status: 'success' },
      );
      expect(callbackUrl).toBe(
        'http://localhost:4000/_Pages/Website/auth/callback?status=success',
      );

      const loginUrl = service.getOAuthLoginUrl(
        { origin: 'http://192.168.1.8:4000', entryPath: '/_Pages/Portal' },
        { error: 'access_denied' },
      );
      expect(loginUrl).toBe(
        'http://192.168.1.8:4000/_Pages/Portal/auth/login?error=access_denied',
      );
    });
  });

  describe('Production Mode', () => {
    const createProdService = () => {
      const configMap: Record<string, string> = {
        [ENV_KEYS.NODE_ENV]: 'production',
        [ENV_KEYS.ALLOWED_ORIGINS]:
          'https://website.example.com,https://portal.example.com,https://admin.example.com',
      };

      const mockConfigService = {
        get: (key: string) => configMap[key],
      } as unknown as ConfigService;

      return new UrlBuilderService(mockConfigService);
    };

    it('should build subdomain URL in production without dev paths', () => {
      const service = createProdService();
      const mockReq = {
        headers: {
          origin: 'https://portal.example.com',
          referer: 'https://portal.example.com/forgot-password',
        },
      } as unknown as Request;

      const url = service.getPasswordResetUrl('sample_token', { req: mockReq });
      expect(url).toBe(
        'https://portal.example.com/reset-password?token=sample_token',
      );
    });
  });
});
