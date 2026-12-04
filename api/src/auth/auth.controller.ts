import {
  Body,
  Controller,
  Post,
  Get,
  Delete,
  Param,
  Query,
  UseGuards,
  UseFilters,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response, Request } from 'express';
import { AuthService } from './auth.service.js';
import { OriginCookieService } from './origin-cookie.service.js';
import { LocalAuthGuard } from './guards/local-auth.guard.js';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard.js';
import { GoogleAuthGuard } from './guards/google-auth.guard.js';
import { FacebookAuthGuard } from './guards/facebook-auth.guard.js';
import { GitHubAuthGuard } from './guards/github-auth.guard.js';
import { AdaptiveCaptchaGuard } from './guards/adaptive-captcha.guard.js';
import { CaptchaGuard } from '../captcha/captcha.guard.js';
import { OAuthExceptionFilter } from './filters/oauth-exception.filter.js';
import { AuthProvider } from './enums/auth-provider.enum.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';
import type { TokenPayload } from './interfaces/token-payload.interface.js';
import type { SessionResponseDto } from './interfaces/device-session.interface.js';
import type { UserGoogleData } from './interfaces/user-google-data.interface.js';
import type { UserFacebookData } from './interfaces/user-facebook-data.interface.js';
import type { UserGitHubData } from './interfaces/user-github-data.interface.js';
import { AppLogger } from '../logger/app-logger.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly originCookieService: OriginCookieService,
    private readonly logger: AppLogger,
  ) {}

  @Public()
  @Post('login')
  @UseGuards(ThrottlerGuard, AdaptiveCaptchaGuard, LocalAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async login(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.logger.info(`User login attempt: ${user.email}`, {
      context: AuthController.name,
      userId: user.id,
      ip: req.ip,
    });

    const loginResult = await this.authService.login(user, req);

    this.authService.setupResponseCookies(
      req,
      res,
      loginResult.accessToken,
      loginResult.refreshToken,
    );

    return loginResult.user;
  }

  @Public()
  @Post('verify-email')
  async verifyEmail(@Body() verifyEmailDto: VerifyEmailDto) {
    return this.authService.verifyEmail(verifyEmailDto.token);
  }

  @Public()
  @Post('resend-verification')
  async resendVerification(
    @Body() dto: ResendVerificationDto,
    @Req() req: Request,
  ) {
    return this.authService.resendVerification(dto.email, req);
  }

  @Public()
  @Post('refresh')
  @UseGuards(JwtRefreshGuard)
  async refresh(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshResult = await this.authService.refreshTokens(user, req);

    this.authService.setupResponseCookies(
      req,
      res,
      refreshResult.accessToken,
      refreshResult.refreshToken,
    );

    return { user: refreshResult.user };
  }

  @Public()
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = this.originCookieService.getRefreshTokenFromRequest(req);
    this.authService.clearResponseCookies(req, res);

    this.logger.info(`User logout requested (Token present: ${!!refreshToken})`, {
      context: AuthController.name,
    });

    return this.authService.logout(refreshToken);
  }

  @Get('profile')
  async getProfile(@Req() req: Request) {
    const tokenPayload = req.user as TokenPayload;
    return this.authService.getProfile(tokenPayload.id);
  }

  @Public()
  @Post('forgot-password')
  @UseGuards(ThrottlerGuard, CaptchaGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() req: Request,
  ) {
    return this.authService.forgotPassword(dto.email, req);
  }

  @Public()
  @Post('reset-password')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async resetPassword(
    @Body() body: ResetPasswordDto,
    @Req() req: Request,
  ) {
    return this.authService.resetPassword(body, req.ip);
  }

  @Post('change-password')
  async changePassword(
    @Req() req: Request,
    @Body() body: ChangePasswordDto,
  ) {
    const tokenPayload = req.user as TokenPayload;
    return this.authService.changePassword(tokenPayload.id, body, req.ip);
  }

  @Get('sessions')
  async listSessions(
    @CurrentUser() user: User,
    @Req() req: Request,
  ): Promise<SessionResponseDto[]> {
    const currentRefreshToken = this.originCookieService.getRefreshTokenFromRequest(req);
    return this.authService.listUserSessions(user.id, currentRefreshToken);
  }

  @Delete('sessions/:sid')
  async revokeSession(
    @CurrentUser() user: User,
    @Param('sid') sid: string,
  ): Promise<{ message: string }> {
    await this.authService.revokeSession(user.id, sid);
    return { message: 'Session revoked successfully' };
  }

  @Delete('sessions')
  async revokeOtherSessions(
    @CurrentUser() user: User,
    @Req() req: Request,
  ): Promise<{ message: string }> {
    const currentRefreshToken = this.originCookieService.getRefreshTokenFromRequest(req);
    await this.authService.revokeOtherSessions(user.id, currentRefreshToken);
    return { message: 'All other sessions revoked successfully' };
  }

  // Google OAuth
  @Public()
  @UseGuards(CaptchaGuard, GoogleAuthGuard)
  @Get('google')
  googleAuth(
    @Query('origin') _origin?: string,
    @Query('entryPath') _entryPath?: string,
  ): void {
    // Handled by GoogleAuthGuard redirect
  }

  @Public()
  @UseGuards(GoogleAuthGuard)
  @UseFilters(OAuthExceptionFilter)
  @Get('google/callback')
  async googleAuthCallback(
    @CurrentUser() googleData: UserGoogleData,
    @Req() req: Request,
    @Res() res: Response,
    @Query('state') state?: string,
  ): Promise<void> {
    const redirectUrl = await this.authService.handleOAuthCallback(
      {
        provider: AuthProvider.Google,
        providerId: googleData.googleId,
        email: googleData.email,
        firstName: googleData.givenName,
        lastName: googleData.familyName,
      },
      req,
      res,
      state,
    );
    res.redirect(redirectUrl);
  }

  // Facebook OAuth
  @Public()
  @UseGuards(CaptchaGuard, FacebookAuthGuard)
  @Get('facebook')
  facebookAuth(
    @Query('origin') _origin?: string,
    @Query('entryPath') _entryPath?: string,
  ): void {
    // Handled by FacebookAuthGuard redirect
  }

  @Public()
  @UseGuards(FacebookAuthGuard)
  @UseFilters(OAuthExceptionFilter)
  @Get('facebook/callback')
  async facebookAuthCallback(
    @CurrentUser() facebookData: UserFacebookData,
    @Req() req: Request,
    @Res() res: Response,
    @Query('state') state?: string,
  ): Promise<void> {
    const redirectUrl = await this.authService.handleOAuthCallback(
      {
        provider: AuthProvider.Facebook,
        providerId: facebookData.facebookId,
        email: facebookData.email,
        firstName: facebookData.givenName,
        lastName: facebookData.familyName,
      },
      req,
      res,
      state,
    );
    res.redirect(redirectUrl);
  }

  // GitHub OAuth
  @Public()
  @UseGuards(CaptchaGuard, GitHubAuthGuard)
  @Get('github')
  githubAuth(
    @Query('origin') _origin?: string,
    @Query('entryPath') _entryPath?: string,
  ): void {
    // Handled by GitHubAuthGuard redirect
  }

  @Public()
  @UseGuards(GitHubAuthGuard)
  @UseFilters(OAuthExceptionFilter)
  @Get('github/callback')
  async githubAuthCallback(
    @CurrentUser() githubData: UserGitHubData,
    @Req() req: Request,
    @Res() res: Response,
    @Query('state') state?: string,
  ): Promise<void> {
    const redirectUrl = await this.authService.handleOAuthCallback(
      {
        provider: AuthProvider.GitHub,
        providerId: githubData.githubId,
        email: githubData.email,
        firstName: githubData.firstName,
        lastName: githubData.lastName,
      },
      req,
      res,
      state,
    );
    res.redirect(redirectUrl);
  }
}

