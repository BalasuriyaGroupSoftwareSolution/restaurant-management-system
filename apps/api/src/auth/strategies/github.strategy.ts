import { Injectable, BadRequestException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type Profile } from 'passport-github';
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from '../../config/env.keys.js';
import type { UserGitHubData } from '../interfaces/user-github-data.interface.js';

@Injectable()
export class GitHubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(configService: ConfigService) {
    super({
      clientID: configService.getOrThrow<string>(ENV_KEYS.GITHUB_CLIENT_ID),
      clientSecret: configService.getOrThrow<string>(ENV_KEYS.GITHUB_CLIENT_SECRET),
      callbackURL: `${configService.getOrThrow<string>(ENV_KEYS.OAUTH_CALLBACK_BASE_URL)}/auth/github/callback`,
      scope: ['user:email'],
    });
  }

  validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: (error: Error | null, user?: UserGitHubData | false) => void,
  ): void {
    const email = profile.emails?.[0]?.value;

    if (!email) {
      done(
        new BadRequestException(
          'GitHub account does not have a verified email address. Please make your email public or verified in GitHub settings.',
        ),
        false,
      );
      return;
    }

    const nameStr = profile.displayName || profile.username || 'GitHub User';
    const nameParts = nameStr.trim().split(/\s+/);
    const firstName = nameParts[0] || 'GitHub';
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

    const githubData: UserGitHubData = {
      email,
      firstName,
      lastName,
      githubId: profile.id,
    };

    done(null, githubData);
  }
}
