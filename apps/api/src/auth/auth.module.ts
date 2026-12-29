import { Module, Global } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { CacheModule } from '@nestjs/cache-manager';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { OriginCookieService } from './origin-cookie.service.js';
import { LocalStrategy } from './strategies/local.strategy.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtRefreshStrategy } from './strategies/refresh.strategy.js';
import { GoogleStrategy } from './strategies/google.strategy.js';
import { FacebookStrategy } from './strategies/facebook.strategy.js';
import { GitHubStrategy } from './strategies/github.strategy.js';
import { JwtCookieAuthGuard } from './guards/jwt-cookie-auth.guard.js';
import { OptionalJwtCookieAuthGuard } from './guards/optional-jwt-cookie-auth.guard.js';
import { GoogleAuthGuard } from './guards/google-auth.guard.js';
import { FacebookAuthGuard } from './guards/facebook-auth.guard.js';
import { GitHubAuthGuard } from './guards/github-auth.guard.js';
import { AdaptiveCaptchaGuard } from './guards/adaptive-captcha.guard.js';
import { OAuthExceptionFilter } from './filters/oauth-exception.filter.js';
import { UserModule } from '../user-domain/user/user.module.js';
import { CaslModule } from './casl/casl.module.js';
import { EmailModule } from '../email/email.module.js';
import { CaptchaModule } from '../captcha/captcha.module.js';
import {
  createCacheConfig,
  createThrottlerConfig,
} from '../config/redis.config.js';

@Global()
@Module({
  imports: [
    UserModule,
    EmailModule,
    CaptchaModule,
    JwtModule.register({}),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        createCacheConfig(configService),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        createThrottlerConfig(configService),
    }),
    CaslModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    OriginCookieService,
    LocalStrategy,
    JwtStrategy,
    JwtRefreshStrategy,
    {
  provide: GoogleStrategy,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const clientId = config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = config.get<string>('GOOGLE_CLIENT_SECRET');
    const callback = config.get<string>('OAUTH_CALLBACK_BASE_URL');

    return clientId && clientSecret && callback
      ? new GoogleStrategy(config)
      : null;
  },
},
{
  provide: FacebookStrategy,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const clientId = config.get<string>('FACEBOOK_CLIENT_ID');
    const clientSecret = config.get<string>('FACEBOOK_CLIENT_SECRET');
    const callback = config.get<string>('OAUTH_CALLBACK_BASE_URL');

    return clientId && clientSecret && callback
      ? new FacebookStrategy(config)
      : null;
  },
},
{
  provide: GitHubStrategy,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const clientId = config.get<string>('GITHUB_CLIENT_ID');
    const clientSecret = config.get<string>('GITHUB_CLIENT_SECRET');
    const callback = config.get<string>('OAUTH_CALLBACK_BASE_URL');

    return clientId && clientSecret && callback
      ? new GitHubStrategy(config)
      : null;
  },
},
    GoogleAuthGuard,
    FacebookAuthGuard,
    GitHubAuthGuard,
    AdaptiveCaptchaGuard,
    OAuthExceptionFilter,
    JwtCookieAuthGuard,
    OptionalJwtCookieAuthGuard,
    {
      provide: APP_GUARD,
      useClass: JwtCookieAuthGuard,
    },
  ],
  exports: [
    AuthService,
    OriginCookieService,
    JwtCookieAuthGuard,
    OptionalJwtCookieAuthGuard,
    GoogleAuthGuard,
    FacebookAuthGuard,
    GitHubAuthGuard,
    AdaptiveCaptchaGuard,
    JwtModule,
    CaslModule,
  ],
})
export class AuthModule {}
