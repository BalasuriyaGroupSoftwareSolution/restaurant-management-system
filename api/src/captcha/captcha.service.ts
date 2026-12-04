import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from '../config/env.keys.js';

interface TurnstileVerifyResponse {
  success: boolean;
  'error-codes'?: string[];
  challenge_ts?: string;
  hostname?: string;
}

@Injectable()
export class CaptchaService {
  private readonly enabled: boolean;
  private readonly secretKey: string;
  private readonly siteKey: string;
  private readonly verifyUrl =
    'https://challenges.cloudflare.com/turnstile/v0/siteverify';

  constructor(private readonly configService: ConfigService) {
    this.enabled =
      this.configService.get<string>(ENV_KEYS.CAPTCHA_ENABLED) === 'true';
    this.secretKey =
      this.configService.get<string>(ENV_KEYS.CAPTCHA_SECRET_KEY) ?? '';
    this.siteKey =
      this.configService.get<string>(ENV_KEYS.CAPTCHA_SITE_KEY) ?? '';
  }

  public isCaptchaEnabled(): boolean {
    return this.enabled;
  }

  public getSiteKey(): string {
    return this.siteKey;
  }

  public async verifyToken(
    token?: string,
    remoteIp?: string,
  ): Promise<boolean> {
    if (!this.enabled) {
      return true;
    }

    if (!token || token.trim().length === 0) {
      throw new BadRequestException('Captcha token is required');
    }

    try {
      const formData = new URLSearchParams();
      formData.append('secret', this.secretKey);
      formData.append('response', token.trim());
      if (remoteIp) {
        formData.append('remoteip', remoteIp);
      }

      const response = await fetch(this.verifyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formData,
      });

      if (!response.ok) {
        throw new BadRequestException('Failed to communicate with captcha verification service');
      }

      const data = (await response.json()) as TurnstileVerifyResponse;

      if (!data.success) {
        throw new BadRequestException('Invalid captcha verification token');
      }

      return true;
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('Captcha verification failed');
    }
  }
}
