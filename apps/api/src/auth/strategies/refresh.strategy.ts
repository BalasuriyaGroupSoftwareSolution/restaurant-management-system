import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { ENV_KEYS } from '../../config/env.keys.js';
import type { TokenPayload } from '../interfaces/token-payload.interface.js';
import { TokenType } from '../enums/token-type.enum.js';
import { AuthService } from '../auth.service.js';
import { OriginCookieService } from '../origin-cookie.service.js';
import { AppLogger } from '../../logger/app-logger.service.js';
import type { User } from '../../user-domain/user/interfaces/user.interface.js';

export const JWT_REFRESH_STRATEGY_NAME = 'jwt-refresh';

@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(
  Strategy,
  JWT_REFRESH_STRATEGY_NAME,
) {
  constructor(
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly originCookieService: OriginCookieService,
    private readonly logger: AppLogger,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request) => {
          return this.originCookieService.getRefreshTokenFromRequest(req) ?? null;
        },
      ]),
      secretOrKey: configService.getOrThrow<string>(ENV_KEYS.JWT_REFRESH_SECRET),
      algorithms: ['HS256'],
      passReqToCallback: true,
    });
  }

  async validate(req: Request, payload: TokenPayload): Promise<User> {
    if (payload.type !== TokenType.Refresh) {
      this.logger.warn('Refresh token validation failed: Invalid token type', {
        context: JwtRefreshStrategy.name,
      });
      throw new UnauthorizedException('Invalid token type');
    }

    const refreshToken = this.originCookieService.getRefreshTokenFromRequest(req);
    if (!refreshToken) {
      this.logger.warn('Refresh token validation failed: Missing token in cookie', {
        context: JwtRefreshStrategy.name,
      });
      throw new BadRequestException('Refresh token not found in request');
    }

    return this.authService.validateRefreshToken(
      payload.id,
      refreshToken,
      payload.sid,
      req.ip,
    );
  }
}
