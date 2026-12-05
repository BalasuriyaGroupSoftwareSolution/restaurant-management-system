import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { createCorsOptions } from './cors.config.js';
import { ENV_KEYS } from './env.keys.js';

describe('createCorsOptions', () => {
  let mockConfigService: ConfigService;

  beforeEach(() => {
    mockConfigService = {
      get: vi.fn((key: string) => {
        if (key === ENV_KEYS.NODE_ENV) return 'development';
        if (key === ENV_KEYS.ALLOWED_ORIGINS) return 'http://localhost:3000,http://localhost:4000';
        return undefined;
      }),
    } as unknown as ConfigService;
  });

  it('should expose x-client-ip and x-request-id in exposedHeaders', () => {
    const options = createCorsOptions(mockConfigService);
    expect(options.exposedHeaders).toContain('x-client-ip');
    expect(options.exposedHeaders).toContain('x-request-id');
  });

  it('should allow requests with no origin (e.g. server-to-server, mobile)', () => {
    const options = createCorsOptions(mockConfigService);
    const callback = vi.fn();

    if (typeof options.origin === 'function') {
      options.origin(undefined, callback);
      expect(callback).toHaveBeenCalledWith(null, true);
    }
  });

  it('should allow origins included in allowed origins', () => {
    const options = createCorsOptions(mockConfigService);
    const callback = vi.fn();

    if (typeof options.origin === 'function') {
      options.origin('http://localhost:3000', callback);
      expect(callback).toHaveBeenCalledWith(null, true);
    }
  });

  it('should reject unauthorized origins', () => {
    const options = createCorsOptions(mockConfigService);
    const callback = vi.fn();

    if (typeof options.origin === 'function') {
      options.origin('http://malicious-site.com', callback);
      expect(callback).toHaveBeenCalledWith(expect.any(Error));
    }
  });

  it('lets the dashboard send the restaurant (tenant) header', () => {
    const options = createCorsOptions(mockConfigService);
    expect(options.allowedHeaders).toContain('x-dineflow-tenant');
  });
});
