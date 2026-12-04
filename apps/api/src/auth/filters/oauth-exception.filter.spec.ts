import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HttpException, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import type { Request, Response } from 'express';
import { OAuthExceptionFilter } from './oauth-exception.filter.js';
import { UrlBuilderService } from '../../routing/url-builder.service.js';
import { AppLogger } from '../../logger/app-logger.service.js';
import { CryptoService } from '../../crypto/crypto.service.js';

describe('OAuthExceptionFilter', () => {
  let filter: OAuthExceptionFilter;
  let mockUrlBuilderService: {
    getOAuthLoginUrl: ReturnType<typeof vi.fn>;
  };
  let mockLogger: {
    error: ReturnType<typeof vi.fn>;
  };
  let mockCryptoService: {
    decodeBase64Url: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockUrlBuilderService = {
      getOAuthLoginUrl: vi.fn(
        (options?: { origin?: string; entryPath?: string }, queryParams?: Record<string, string>) => {
          const origin = options?.origin ?? 'http://localhost:4000';
          const entryPath = options?.entryPath ?? '';
          const query = queryParams ? new URLSearchParams(queryParams).toString() : '';
          return `${origin}${entryPath}/auth/login?${query}`;
        },
      ),
    };

    mockLogger = {
      error: vi.fn(),
    };

    mockCryptoService = {
      decodeBase64Url: vi.fn((encoded?: string) => {
        if (!encoded) return null;
        try {
          return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        } catch {
          return null;
        }
      }),
    };

    filter = new OAuthExceptionFilter(
      mockUrlBuilderService as unknown as UrlBuilderService,
      mockLogger as unknown as AppLogger,
      mockCryptoService as unknown as CryptoService,
    );
  });

  it('should redirect with access_denied code to default login path when UNAUTHORIZED exception occurs', () => {
    const mockRedirect = vi.fn();
    const mockResponse = { redirect: mockRedirect } as unknown as Response;
    const mockRequest = { originalUrl: '/auth/google/callback', query: {} } as unknown as Request;

    const mockHost = {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
        getResponse: () => mockResponse,
      }),
    } as unknown as ArgumentsHost;

    const exception = new HttpException(
      'User denied access',
      HttpStatus.UNAUTHORIZED,
    );
    filter.catch(exception, mockHost);

    expect(mockLogger.error).toHaveBeenCalled();
    expect(mockUrlBuilderService.getOAuthLoginUrl).toHaveBeenCalledWith(
      expect.objectContaining({ origin: undefined, entryPath: undefined }),
      { error: 'access_denied' },
    );
    expect(mockRedirect).toHaveBeenCalledWith(
      'http://localhost:4000/auth/login?error=access_denied',
    );
  });

  it('should decode state, sanitize internal error to oauth_failed, and redirect to originating entry point', () => {
    const mockRedirect = vi.fn();
    const mockResponse = { redirect: mockRedirect } as unknown as Response;

    const statePayload = {
      nonce: '123',
      origin: 'http://localhost:4000',
      entryPath: '/_Pages/Website',
    };
    const encodedState = Buffer.from(JSON.stringify(statePayload)).toString(
      'base64url',
    );

    const mockRequest = {
      originalUrl: `/auth/github/callback?state=${encodedState}`,
      query: { state: encodedState },
    } as unknown as Request;

    const mockHost = {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
        getResponse: () => mockResponse,
      }),
    } as unknown as ArgumentsHost;

    const exception = new Error('Database connection failed');
    filter.catch(exception, mockHost);

    expect(mockLogger.error).toHaveBeenCalled();
    expect(mockCryptoService.decodeBase64Url).toHaveBeenCalledWith(encodedState);
    expect(mockUrlBuilderService.getOAuthLoginUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: 'http://localhost:4000',
        entryPath: '/_Pages/Website',
      }),
      { error: 'oauth_failed' },
    );
    expect(mockRedirect).toHaveBeenCalledWith(
      'http://localhost:4000/_Pages/Website/auth/login?error=oauth_failed',
    );
  });
});
