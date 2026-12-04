import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { ENV_KEYS } from '../../config/env.keys.js';
import { AuthService } from '../auth.service.js';
import { OriginCookieService } from '../origin-cookie.service.js';
import { TokenType } from '../enums/token-type.enum.js';
import type { TokenPayload } from '../interfaces/token-payload.interface.js';

@Injectable()
export class OptionalJwtCookieAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly originCookieService: OriginCookieService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.setHeader('Pragma', 'no-cache');

    try {
      const accessToken = this.originCookieService.getAccessTokenFromRequest(req);
      if (!accessToken) {
        return true;
      }

      const payload = await this.jwtService.verifyAsync<TokenPayload>(accessToken, {
        secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_ACCESS_SECRET),
        algorithms: ['HS256'],
      });

      if (payload.type === TokenType.Access) {
        await this.authService.assertAccessTokenSubjectActive(payload.id);
        req.user = payload;
      }
    } catch {
      // For optional auth, token failures do not block public access
      req.user = undefined;
    }

    return true;
  }
}
