import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import type { Request } from 'express';
import { CaptchaService } from '../../captcha/captcha.service.js';
import { AuthService } from '../auth.service.js';

@Injectable()
export class AdaptiveCaptchaGuard implements CanActivate {
  constructor(
    private readonly captchaService: CaptchaService,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.captchaService.isCaptchaEnabled()) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const body = request.body as Record<string, unknown> | undefined;
    const email =
      (typeof body?.userEmail === 'string' ? body.userEmail : undefined) ??
      (typeof body?.email === 'string' ? body.email : undefined);

    const forwarded = request.headers['x-forwarded-for'];
    const cfConnectingIp = request.headers['cf-connecting-ip'];
    const remoteIp =
      (typeof cfConnectingIp === 'string' ? cfConnectingIp : undefined) ??
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ??
      request.socket.remoteAddress;

    const isCaptchaRequired = await this.authService.isCaptchaRequiredForLogin(
      email,
      remoteIp,
    );

    if (!isCaptchaRequired) {
      return true;
    }

    const tokenFromHeader = request.headers['x-captcha-token'];
    const token =
      (typeof body?.captchaToken === 'string' ? body.captchaToken : undefined) ??
      (typeof request.query?.captchaToken === 'string'
        ? request.query.captchaToken
        : undefined) ??
      (typeof tokenFromHeader === 'string' ? tokenFromHeader : undefined);

    if (!token) {
      throw new BadRequestException(
        'Captcha token is required due to consecutive failed login attempts',
      );
    }

    return this.captchaService.verifyToken(token, remoteIp);
  }
}

