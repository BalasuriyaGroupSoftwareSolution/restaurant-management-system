import type { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from './env.keys.js';

export type TrustProxySetting = boolean | number | string;

export function getTrustProxySetting(configService: ConfigService): TrustProxySetting {
  const rawValue = configService.get<string>(ENV_KEYS.TRUST_PROXY);
  if (!rawValue) {
    return false;
  }

  const trimmed = rawValue.trim();
  if (trimmed === 'false') {
    return false;
  }
  if (trimmed === 'true') {
    return true;
  }

  const numericValue = Number(trimmed);
  if (!Number.isNaN(numericValue)) {
    return numericValue;
  }

  return trimmed;
}
