import { Injectable, Inject, type LoggerService } from '@nestjs/common';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import type { Logger as WinstonLogger } from 'winston';
import { getContext } from '../common/request-context.js';

@Injectable()
export class AppLogger implements LoggerService {
  constructor(
    @Inject(WINSTON_MODULE_PROVIDER)
    private readonly winston: WinstonLogger,
  ) {}

  private withContext(meta?: Record<string, unknown> | string): Record<string, unknown> {
    const ctx = getContext();
    if (typeof meta === 'string') {
      return { ...ctx, context: meta };
    }
    if (meta && typeof meta === 'object') {
      return { ...ctx, ...meta };
    }
    return { ...ctx };
  }

  fatal(message: string, error?: Error, meta?: Record<string, unknown> | string): void {
    this.winston.error(`[FATAL] ${message}`, {
      ...this.withContext(meta),
      ...(error && { stack: error.stack, errorMessage: error.message }),
    });
  }

  error(message: string, error?: Error | string, meta?: Record<string, unknown> | string): void {
    const errorDetails =
      error instanceof Error
        ? { stack: error.stack, errorMessage: error.message }
        : typeof error === 'string'
          ? { errorMessage: error }
          : {};

    this.winston.error(message, {
      ...this.withContext(meta),
      ...errorDetails,
    });
  }

  warn(message: string, meta?: Record<string, unknown> | string): void {
    this.winston.warn(message, this.withContext(meta));
  }

  log(message: string, meta?: Record<string, unknown> | string): void {
    this.info(message, meta);
  }

  info(message: string, meta?: Record<string, unknown> | string): void {
    this.winston.info(message, this.withContext(meta));
  }

  http(message: string, meta?: Record<string, unknown> | string): void {
    this.winston.http(message, this.withContext(meta));
  }

  debug(message: string, meta?: Record<string, unknown> | string): void {
    this.winston.debug(message, this.withContext(meta));
  }

  verbose(message: string, meta?: Record<string, unknown> | string): void {
    this.winston.verbose(message, this.withContext(meta));
  }
}
