
import {
  Injectable,
  ServiceUnavailableException,
  type ExecutionContext,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { ENV_KEYS } from '../../config/env.keys.js';
import { AuthService } from '../auth.service.js';

@Injectable()
export class FacebookAuthGuard extends AuthGuard('facebook') {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    const configured =
      this.configService.get<string>(ENV_KEYS.FACEBOOK_CLIENT_ID) &&
      this.configService.get<string>(ENV_KEYS.FACEBOOK_CLIENT_SECRET) &&
      this.configService.get<string>(ENV_KEYS.OAUTH_CALLBACK_BASE_URL);

    if (!configured) {
      throw new ServiceUnavailableException(
        'Facebook sign-in is not configured.',
      );
    }

    return super.canActivate(context);
  }

  override getAuthenticateOptions(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const origin = req.query?.origin as string | undefined;
    const entryPath = req.query?.entryPath as string | undefined;
    const existingState = req.query?.state as string | undefined;

    const state =
      existingState ??
      this.authService.generateOAuthState(origin, entryPath);

    return state ? { state } : {};
  }
}
