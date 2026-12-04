import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import type { Request } from 'express';
import { CaptchaService } from './captcha.service.js';

@Injectable()
export class CaptchaGuard implements CanActivate {
  constructor(private readonly captchaService: CaptchaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.captchaService.isCaptchaEnabled()) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const body = request.body as Record<string, unknown> | undefined;
    const query = request.query as Record<string, string | undefined> | undefined;

    const tokenFromHeader = request.headers['x-captcha-token'];
    const token =
      (typeof body?.captchaToken === 'string' ? body.captchaToken : undefined) ??
      query?.captchaToken ??
      (typeof tokenFromHeader === 'string' ? tokenFromHeader : undefined);

    if (!token) {
      throw new BadRequestException('Captcha token is required');
    }

    const forwarded = request.headers['x-forwarded-for'];
    const cfConnectingIp = request.headers['cf-connecting-ip'];
    const remoteIp =
      (typeof cfConnectingIp === 'string' ? cfConnectingIp : undefined) ??
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ??
      request.socket.remoteAddress;

    return this.captchaService.verifyToken(token, remoteIp);
  }
}
