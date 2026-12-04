import { BadRequestException, HttpStatus, InternalServerErrorException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import type { Response } from 'express';
import { GlobalExceptionFilter } from './global-exception.filter.js';
import type { AppLogger } from '../logger/app-logger.service.js';

describe('GlobalExceptionFilter', () => {
  let filter: GlobalExceptionFilter;
  let mockLogger: AppLogger;
  let mockResponse: Partial<Response>;
  let mockHost: ArgumentsHost;

  beforeEach(() => {
    mockLogger = {
      error: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      log: vi.fn(),
      debug: vi.fn(),
    } as unknown as AppLogger;

    mockResponse = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    mockHost = {
      switchToHttp: () => ({
        getResponse: () => mockResponse as Response,
        getRequest: vi.fn(),
        getNext: vi.fn(),
      }),
    } as unknown as ArgumentsHost;

    filter = new GlobalExceptionFilter(mockLogger);
  });

  it('should pass through standard HttpExceptions with their status and body', () => {
    const exception = new BadRequestException('Invalid payload');
    filter.catch(exception, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(mockResponse.json).toHaveBeenCalledWith(exception.getResponse());
  });

  it('should log 500 HttpExceptions and return them', () => {
    const exception = new InternalServerErrorException('Database failure');
    filter.catch(exception, mockHost);

    expect(mockLogger.error).toHaveBeenCalledWith('Unhandled HttpException', exception);
    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it('should mask unexpected runtime errors and return generic 500 response', () => {
    const rawError = new Error('Postgres connection pool exhausted');
    filter.catch(rawError, mockHost);

    expect(mockLogger.error).toHaveBeenCalledWith('Unhandled exception', rawError);
    expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(mockResponse.json).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    });
  });
});
