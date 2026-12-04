import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ENV_KEYS } from '../../config/env.keys.js';
import { AuthService } from '../auth.service.js';
import { OriginCookieService } from '../origin-cookie.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { AppLogger } from '../../logger/app-logger.service.js';
import { TokenType } from '../enums/token-type.enum.js';
import type { TokenPayload } from '../interfaces/token-payload.interface.js';
import { getContext } from '../../common/request-context.js';

@Injectable()
export class JwtCookieAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly originCookieService: OriginCookieService,
    private readonly reflector: Reflector,
    private readonly logger: AppLogger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.setHeader('Pragma', 'no-cache');

    const requestOrigin = this.originCookieService.getAllowedRequestOrigin(req);
    const accessToken = this.originCookieService.getAccessTokenFromRequest(req);
    const refreshToken = this.originCookieService.getRefreshTokenFromRequest(req);

    if (!accessToken && !refreshToken) {
      this.logger.warn(`Access denied: Missing auth tokens for origin ${requestOrigin}`, {
        context: JwtCookieAuthGuard.name,
        ip: req.ip,
      });
      throw new UnauthorizedException('Missing authentication tokens');
    }

    if (!accessToken) {
      this.logger.warn(`Access denied: Missing access token (expired) for origin ${requestOrigin}`, {
        context: JwtCookieAuthGuard.name,
        ip: req.ip,
      });
      throw new ForbiddenException('Invalid or expired access token');
    }

    try {
      const payload = await this.jwtService.verifyAsync<TokenPayload>(accessToken, {
        secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_ACCESS_SECRET),
        algorithms: ['HS256'],
      });

      if (payload.type !== TokenType.Access) {
        throw new ForbiddenException('Invalid token type');
      }

      await this.authService.assertAccessTokenSubjectActive(payload.id);

      req.user = payload;
      const ctx = getContext();
      if (ctx) {
        ctx.userId = payload.id;
      }
      return true;
    } catch {
      this.logger.warn(`Access denied: Invalid or expired access token for origin ${requestOrigin}`, {
        context: JwtCookieAuthGuard.name,
        ip: req.ip,
      });
      throw new ForbiddenException('Invalid or expired access token');
    }
  }
}
