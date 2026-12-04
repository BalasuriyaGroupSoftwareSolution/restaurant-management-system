import { Injectable, BadRequestException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type Profile } from 'passport-facebook';
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from '../../config/env.keys.js';
import type { UserFacebookData } from '../interfaces/user-facebook-data.interface.js';

@Injectable()
export class FacebookStrategy extends PassportStrategy(Strategy, 'facebook') {
  constructor(configService: ConfigService) {
    super({
      clientID: configService.getOrThrow<string>(ENV_KEYS.FACEBOOK_CLIENT_ID),
      clientSecret: configService.getOrThrow<string>(ENV_KEYS.FACEBOOK_CLIENT_SECRET),
      callbackURL: `${configService.getOrThrow<string>(ENV_KEYS.OAUTH_CALLBACK_BASE_URL)}/auth/facebook/callback`,
      profileFields: ['id', 'displayName', 'emails', 'name'],
      scope: ['email', 'public_profile'],
      enableProof: true,
    });
  }

  validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: (error: Error | null, user?: UserFacebookData | false) => void,
  ): void {
    const email = profile.emails?.[0]?.value;

    if (!email) {
      done(
        new BadRequestException(
          'Facebook account does not have an associated email address.',
        ),
        false,
      );
      return;
    }

    const facebookData: UserFacebookData = {
      email,
      familyName: profile.name?.familyName || '',
      givenName:
        profile.name?.givenName || profile.displayName || 'Facebook User',
      facebookId: profile.id,
    };

    done(null, facebookData);
  }
}
