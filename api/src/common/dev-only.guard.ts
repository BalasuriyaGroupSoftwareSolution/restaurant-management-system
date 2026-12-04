import {
  type CanActivate,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from '../config/env.keys.js';

/**
 * Answers 404 outside development so dev-only routes do not exist elsewhere.
 * Reads env through ConfigService so it sees the loaded .env.
 */
@Injectable()
export class DevOnlyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(): boolean {
    if (this.configService.get<string>(ENV_KEYS.NODE_ENV) !== 'development') {
      throw new NotFoundException();
    }
    return true;
  }
}
