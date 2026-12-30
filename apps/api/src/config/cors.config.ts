import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';
import type { ConfigService } from '@nestjs/config';
import { TENANT_HEADER } from '@dineflow/shared-types';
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
      // The dashboard names the restaurant it works on in this header (Stage 2).
      TENANT_HEADER,
      // A till running in a browser says which version it is, like a Windows till.
      'X-DineFlow-POS-Version',
    ],
    exposedHeaders: ['x-client-ip', 'x-request-id'],
  };
}
