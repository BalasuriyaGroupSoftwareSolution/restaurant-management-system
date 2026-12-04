import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';
import type { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from './env.keys.js';
import {
  getAllowedOrigins,
  isOriginAllowed,
} from '../common/utils/origin.util.js';

export function createCorsOptions(configService: ConfigService): CorsOptions {
  const isProduction =
    configService.get<string>(ENV_KEYS.NODE_ENV) === 'production';
  const allowedOrigins = getAllowedOrigins(configService);

  return {
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }

      if (isOriginAllowed(origin, allowedOrigins, isProduction)) {
        return callback(null, true);
      }

      return callback(new Error(`CORS origin not allowed: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'Authorization',
      'Origin',
      'X-Requested-With',
    ],
    exposedHeaders: ['x-client-ip', 'x-request-id'],
  };
}
