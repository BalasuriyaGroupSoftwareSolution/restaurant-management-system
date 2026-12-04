import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { AppLogger } from './app-logger.service.js';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  constructor(private readonly logger: AppLogger) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const { ip, method, originalUrl: url } = request;
    const userAgent = request.get('user-agent') || '';
    const startTime = Date.now();

    response.on('finish', () => {
      const { statusCode } = response;
      const contentLength = response.get('content-length') || '0';
      const durationMs = Date.now() - startTime;

      // Skip successful health checks to avoid log flooding
      if (url.startsWith('/health') && statusCode < 400) {
        return;
      }

      const logPayload = {
        method,
        url,
        statusCode,
        durationMs,
        contentLength,
        ip,
        userAgent,
        context: 'HTTP',
      };

      if (statusCode >= 500) {
        this.logger.error('HTTP Request Failed', undefined, logPayload);
      } else if (statusCode >= 400) {
        this.logger.warn('HTTP Request Warning', logPayload);
      } else {
        this.logger.log('HTTP Request', logPayload);
      }
    });

    next();
  }
}

