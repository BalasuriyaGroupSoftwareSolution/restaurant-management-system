import { Injectable, BadRequestException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type Profile, type VerifyCallback } from 'passport-google-oauth20';
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from '../../config/env.keys.js';
import type { UserGoogleData } from '../interfaces/user-google-data.interface.js';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(configService: ConfigService) {
    super({
      clientID: configService.getOrThrow<string>(ENV_KEYS.GOOGLE_CLIENT_ID),
      clientSecret: configService.getOrThrow<string>(ENV_KEYS.GOOGLE_CLIENT_SECRET),
      callbackURL: `${configService.getOrThrow<string>(ENV_KEYS.OAUTH_CALLBACK_BASE_URL)}/auth/google/callback`,
      scope: ['email', 'profile'],
    });
  }

  validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: VerifyCallback,
  ): void {
    const email = profile.emails?.[0]?.value;

    if (!email) {
      done(
        new BadRequestException(
          'Google account does not have an associated email address.',
        ),
        false,
      );
      return;
    }

    const googleData: UserGoogleData = {
      email,
      givenName: profile.name?.givenName || profile.displayName || 'Google',
      familyName: profile.name?.familyName || '',
      googleId: profile.id,
    };

    done(null, googleData);
  }
}
