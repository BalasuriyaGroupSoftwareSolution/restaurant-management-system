import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { LoggerMiddleware } from './logger.middleware.js';
import type { AppLogger } from './app-logger.service.js';

describe('LoggerMiddleware', () => {
  let middleware: LoggerMiddleware;
  let mockLogger: AppLogger;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockLogger = {
      fatal: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      log: vi.fn(),
      info: vi.fn(),
      http: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
    } as unknown as AppLogger;

    mockNext = vi.fn();
    middleware = new LoggerMiddleware(mockLogger);
  });

  it('should be defined', () => {
    expect(middleware).toBeDefined();
  });

  it('should skip logging for successful health checks (statusCode < 400)', () => {
    let finishCallback: () => void = () => {};

    const mockRequest = {
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/health',
      get: vi.fn().mockReturnValue('test-agent'),
    } as unknown as Request;

    const mockResponse = {
      statusCode: 200,
      get: vi.fn().mockReturnValue('100'),
      on: vi.fn().mockImplementation((event: string, cb: () => void) => {
        if (event === 'finish') {
          finishCallback = cb;
        }
      }),
    } as unknown as Response;

    middleware.use(mockRequest, mockResponse, mockNext);
    expect(mockNext).toHaveBeenCalledTimes(1);

    finishCallback();
    expect(mockLogger.log).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it('should log failed health checks with error level (statusCode >= 500)', () => {
    let finishCallback: () => void = () => {};

    const mockRequest = {
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/health',
      get: vi.fn().mockReturnValue('test-agent'),
    } as unknown as Request;

    const mockResponse = {
      statusCode: 503,
      get: vi.fn().mockReturnValue('100'),
      on: vi.fn().mockImplementation((event: string, cb: () => void) => {
        if (event === 'finish') {
          finishCallback = cb;
        }
      }),
    } as unknown as Response;

    middleware.use(mockRequest, mockResponse, mockNext);
    expect(mockNext).toHaveBeenCalledTimes(1);

    finishCallback();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'HTTP Request Failed',
      undefined,
      expect.objectContaining({
        method: 'GET',
        url: '/health',
        statusCode: 503,
      }),
    );
  });

  it('should log 4xx client errors with warn level', () => {
    let finishCallback: () => void = () => {};

    const mockRequest = {
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/api/v1/users',
      get: vi.fn().mockReturnValue('test-agent'),
    } as unknown as Request;

    const mockResponse = {
      statusCode: 404,
      get: vi.fn().mockReturnValue('100'),
      on: vi.fn().mockImplementation((event: string, cb: () => void) => {
        if (event === 'finish') {
          finishCallback = cb;
        }
      }),
    } as unknown as Response;

    middleware.use(mockRequest, mockResponse, mockNext);
    expect(mockNext).toHaveBeenCalledTimes(1);

    finishCallback();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      'HTTP Request Warning',
      expect.objectContaining({
        method: 'GET',
        url: '/api/v1/users',
        statusCode: 404,
      }),
    );
  });

  it('should log successful 2xx/3xx requests with log level', () => {
    let finishCallback: () => void = () => {};

    const mockRequest = {
      ip: '127.0.0.1',
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      get: vi.fn().mockReturnValue('test-agent'),
    } as unknown as Request;

    const mockResponse = {
      statusCode: 200,
      get: vi.fn().mockReturnValue('100'),
      on: vi.fn().mockImplementation((event: string, cb: () => void) => {
        if (event === 'finish') {
          finishCallback = cb;
        }
      }),
    } as unknown as Response;

    middleware.use(mockRequest, mockResponse, mockNext);
    expect(mockNext).toHaveBeenCalledTimes(1);

    finishCallback();
    expect(mockLogger.log).toHaveBeenCalledWith(
      'HTTP Request',
      expect.objectContaining({
        method: 'POST',
        url: '/api/v1/auth/login',
        statusCode: 200,
      }),
    );
  });
});

