import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { OriginCookieService } from './origin-cookie.service.js';
import { ENV_KEYS } from '../config/env.keys.js';

describe('OriginCookieService (Option 1: DEV_ENTRY_PATHS)', () => {
  describe('Development Mode (Multi-page on Port 4000)', () => {
    const createDevService = () => {
      const configMap: Record<string, string> = {
        [ENV_KEYS.NODE_ENV]: 'development',
        [ENV_KEYS.ALLOWED_ORIGINS]:
          'http://localhost:4000,http://127.0.0.1:4000,http://192.168.1.8:4000',
        [ENV_KEYS.AUTH_COOKIE_PREFIXES]: 'web_,portal_',
        [ENV_KEYS.DEV_ENTRY_PATHS]: '/_Pages/Website,/_Pages/Portal',
      };

      const mockConfigService = {
        get: (key: string) => configMap[key],
        getOrThrow: (key: string) => {
          const val = configMap[key];
          if (!val) throw new Error(`Missing ${key}`);
          return val;
        },
      } as unknown as ConfigService;

      return new OriginCookieService(mockConfigService);
    };

    it('should assign web_ prefix to Website requests based on referer path', () => {
      const service = createDevService();
      const mockReq = {
        method: 'POST',
        headers: {
          origin: 'http://localhost:4000',
          referer: 'http://localhost:4000/_Pages/Website/login',
        },
      } as unknown as Request;

      expect(service.getCookiePrefix(mockReq)).toBe('web_');
      expect(service.getAccessTokenCookieName(mockReq)).toBe('web_accessToken');
      expect(service.getRefreshTokenCookieName(mockReq)).toBe('web_refreshToken');
    });

    it('should assign portal_ prefix to Portal requests based on referer path', () => {
      const service = createDevService();
      const mockReq = {
        method: 'POST',
        headers: {
          origin: 'http://localhost:4000',
          referer: 'http://localhost:4000/_Pages/Portal/login',
        },
      } as unknown as Request;

      expect(service.getCookiePrefix(mockReq)).toBe('portal_');
      expect(service.getAccessTokenCookieName(mockReq)).toBe('portal_accessToken');
      expect(service.getRefreshTokenCookieName(mockReq)).toBe('portal_refreshToken');
    });

    it('should assign portal_ prefix when connecting from local network IP', () => {
      const service = createDevService();
      const mockReq = {
        method: 'POST',
        headers: {
          origin: 'http://192.168.1.8:4000',
          referer: 'http://192.168.1.8:4000/_Pages/Portal/dashboard',
        },
      } as unknown as Request;

      expect(service.getCookiePrefix(mockReq)).toBe('portal_');
      expect(service.getAccessTokenCookieName(mockReq)).toBe('portal_accessToken');
    });

    it('should set distinct cookies for Portal and Website in dev', () => {
      const service = createDevService();
      const cookiesSet: Record<string, string> = {};

      const mockRes = {
        cookie: (name: string, val: string) => {
          cookiesSet[name] = val;
        },
      } as unknown as Response;

      const websiteReq = {
        method: 'POST',
        headers: {
          origin: 'http://localhost:4000',
          referer: 'http://localhost:4000/_Pages/Website/login',
        },
      } as unknown as Request;

      const portalReq = {
        method: 'POST',
        headers: {
          origin: 'http://localhost:4000',
          referer: 'http://localhost:4000/_Pages/Portal/login',
        },
      } as unknown as Request;

      service.setAuthCookies(mockRes, websiteReq, 'web_token_123', 'web_refresh_123', 900000, 604800000);
      service.setAuthCookies(mockRes, portalReq, 'portal_token_456', 'portal_refresh_456', 900000, 604800000);

      expect(cookiesSet['web_accessToken']).toBe('web_token_123');
      expect(cookiesSet['portal_accessToken']).toBe('portal_token_456');
    });
  });

  describe('Production Mode (Distinct Subdomains)', () => {
    const createProdService = () => {
      const configMap: Record<string, string> = {
        [ENV_KEYS.NODE_ENV]: 'production',
        [ENV_KEYS.ALLOWED_ORIGINS]:
          'https://website.example.com,https://portal.example.com,https://admin.example.com',
        [ENV_KEYS.AUTH_COOKIE_PREFIXES]: 'web_,portal_,admin_',
      };

      const mockConfigService = {
        get: (key: string) => configMap[key],
        getOrThrow: (key: string) => {
          const val = configMap[key];
          if (!val) throw new Error(`Missing ${key}`);
          return val;
        },
      } as unknown as ConfigService;

      return new OriginCookieService(mockConfigService);
    };

    it('should assign 1-to-1 prefixes in production based on domain', () => {
      const service = createProdService();

      const websiteReq = {
        method: 'POST',
        headers: { origin: 'https://website.example.com' },
      } as unknown as Request;

      const portalReq = {
        method: 'POST',
        headers: { origin: 'https://portal.example.com' },
      } as unknown as Request;

      const adminReq = {
        method: 'POST',
        headers: { origin: 'https://admin.example.com' },
      } as unknown as Request;

      expect(service.getAccessTokenCookieName(websiteReq)).toBe('web_accessToken');
      expect(service.getAccessTokenCookieName(portalReq)).toBe('portal_accessToken');
      expect(service.getAccessTokenCookieName(adminReq)).toBe('admin_accessToken');
    });

    it('should set secure: true and sameSite: none in production', () => {
      const service = createProdService();
      const options = service.getCookieOptions();

      expect(options.secure).toBe(true);
      expect(options.sameSite).toBe('none');
      expect(options.httpOnly).toBe(true);
      expect(options.path).toBe('/');
    });
  });
});
