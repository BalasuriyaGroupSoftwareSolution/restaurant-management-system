import {
  Injectable,
  Inject,
  UnauthorizedException,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { CACHE_MANAGER, type Cache } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { ENV_KEYS } from '../config/env.keys.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { UserService } from '../user-domain/user/user.service.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';
import { AccountStatus } from '../user-domain/user/enums/account-status.enum.js';
import { TokenType } from './enums/token-type.enum.js';
import type { OAuthProvider } from './enums/auth-provider.enum.js';
import type { TokenPayload } from './interfaces/token-payload.interface.js';
import type { LoginResponse } from './interfaces/login-response.interface.js';
import type { RefreshTokenResponse } from './interfaces/refresh-token-response.interface.js';
import type { ProfileResponse } from './interfaces/profile-response.interface.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type {
  DeviceSession,
  SessionResponseDto,
  CachedGraceToken,
} from './interfaces/device-session.interface.js';
import type { OAuthStatePayload } from './interfaces/oauth-state.interface.js';
import { OriginCookieService } from './origin-cookie.service.js';
import { AppLogger } from '../logger/app-logger.service.js';
import { parseDurationToMs } from '../common/utils/duration.util.js';
import { UrlBuilderService } from '../routing/url-builder.service.js';
import { EmailService } from '../email/email.service.js';
import { createPasswordResetEmail } from '../email/templates/password-reset.template.js';
import { createEmailVerificationEmail } from '../email/templates/email-verification.template.js';

// Precomputed bcrypt hash to ensure constant-time response on non-existent accounts
const DUMMY_PASSWORD_HASH =
  '$2b$12$KIX9Q4M2p6hN4fN8Q6Y9euS9cUe7X0G6H2g9Yc1ZzK5L1t5H6VJTa';

const AUTH_CACHE_PREFIX = {
  SESSION: 'auth:session',
  USER_SESSIONS: 'auth:user-sessions',
  GRACE: 'auth:grace',
  OAUTH_NONCE: 'auth:oauth:nonce',
} as const;

@Injectable()
export class AuthService {
  private readonly MAX_FAILED_LOGIN_ATTEMPTS = 5;
  private readonly ADAPTIVE_CAPTCHA_THRESHOLD = 3;
  private readonly FAILED_LOGIN_WINDOW_MS = 60_000;
  private readonly GRACE_PERIOD_TTL_MS = 30_000;
  private readonly OAUTH_NONCE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly originCookieService: OriginCookieService,
    private readonly logger: AppLogger,
    private readonly urlBuilderService: UrlBuilderService,
    private readonly emailService: EmailService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  private getExpiresInSeconds(envKey: string): number {
    return Math.floor(
      parseDurationToMs(this.configService.getOrThrow<string>(envKey)) / 1000,
    );
  }

  private getRefreshSessionTtlMs(): number {
    return parseDurationToMs(
      this.configService.getOrThrow<string>(ENV_KEYS.REFRESH_JWT_EXPIRES_IN),
    );
  }

  private sessionKey(userId: string, sid: string): string {
    return `${AUTH_CACHE_PREFIX.SESSION}:${userId}:${sid}`;
  }

  private userSessionsKey(userId: string): string {
    return `${AUTH_CACHE_PREFIX.USER_SESSIONS}:${userId}`;
  }

  private graceTokenKey(tokenHash: string): string {
    return `${AUTH_CACHE_PREFIX.GRACE}:${tokenHash}`;
  }

  async generateAccessToken(payload: Omit<TokenPayload, 'type'>): Promise<string> {
    const fullPayload: TokenPayload = {
      ...payload,
      type: TokenType.Access,
    };

    const expiresInSec = this.getExpiresInSeconds(
      ENV_KEYS.ACCESS_JWT_EXPIRES_IN,
    );

    return this.jwtService.signAsync(fullPayload, {
      secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_ACCESS_SECRET),
      expiresIn: expiresInSec,
      algorithm: 'HS256',
    });
  }

  async generateRefreshToken(payload: Omit<TokenPayload, 'type'>): Promise<string> {
    const fullPayload: TokenPayload = {
      ...payload,
      type: TokenType.Refresh,
      jti: this.cryptoService.generateUuid(),
      sid: payload.sid ?? this.cryptoService.generateUuid(),
    };

    const expiresInSec = this.getExpiresInSeconds(
      ENV_KEYS.REFRESH_JWT_EXPIRES_IN,
    );

    return this.jwtService.signAsync(fullPayload, {
      secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_REFRESH_SECRET),
      expiresIn: expiresInSec,
      algorithm: 'HS256',
    });
  }

  async verifyAccessToken(token: string): Promise<TokenPayload> {
    return this.jwtService.verifyAsync<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_ACCESS_SECRET),
      algorithms: ['HS256'],
    });
  }

  async verifyRefreshToken(token: string): Promise<TokenPayload> {
    return this.jwtService.verifyAsync<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>(ENV_KEYS.JWT_REFRESH_SECRET),
      algorithms: ['HS256'],
    });
  }

  async assertAccessTokenSubjectActive(userId: string): Promise<void> {
    const user = await this.userService.findOne(userId);
    if (!user) {
      this.logger.warn(`Access assertion failed: User ${userId} not found`, {
        context: AuthService.name,
      });
      throw new UnauthorizedException('Access denied: Account not found');
    }

    this.assertAccountActive(user, 'Access denied');
  }

  public assertAccountActive(user: User, logPrefix: string): void {
    if (user.status === AccountStatus.Deleted) {
      this.logger.warn(`${logPrefix}: User ${user.id} account is deleted`, {
        context: AuthService.name,
      });
      throw new UnauthorizedException('Account is no longer accessible');
    }

    if (user.status === AccountStatus.Pending) {
      this.logger.warn(`${logPrefix}: User ${user.id} account is pending verification`, {
        context: AuthService.name,
      });
      throw new UnauthorizedException('Account is pending verification');
    }
  }

  private async findActiveUserByEmail(email: string): Promise<User | null> {
    const user = await this.userService.findByEmail(email);
    if (!user || user.status === AccountStatus.Deleted) {
      return null;
    }
    return user;
  }

  async login(user: User, req: Request): Promise<LoginResponse> {
    const origin = this.originCookieService.getAllowedRequestOrigin(req);
    this.logger.info(`Login successful for user ${user.id} from origin ${origin}`, {
      context: AuthService.name,
      userId: user.id,
      ip: req.ip,
    });

    const sid = this.cryptoService.generateUuid();

    const accessToken = await this.generateAccessToken({
      id: user.id,
      email: user.email,
    });
    const refreshToken = await this.generateRefreshToken({
      id: user.id,
      email: user.email,
      sid,
    });

    const refreshTokenHash = this.cryptoService.hashToken(refreshToken);
    await this.createSession(user.id, sid, refreshTokenHash, req);
    await this.userService.updateRefreshTokenHash(user.id, refreshTokenHash);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
      },
    };
  }

  async verifyUser(userEmail: string, password: string, ip?: string): Promise<User> {
    const normalizedEmail = userEmail.toLowerCase().trim();

    if (await this.isLoginLockedOut(normalizedEmail, ip)) {
      this.logger.warn(`Login rejected: Account or IP locked out for ${normalizedEmail}`, {
        context: AuthService.name,
        ip,
      });
      throw new HttpException(
        'Too many failed login attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.userService.findByEmail(normalizedEmail);
    const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;

    const isPasswordValid = await this.cryptoService.compare(password, passwordHash);

    if (!isPasswordValid || !user) {
      await this.recordFailedLoginAttempt(normalizedEmail, ip);
      this.logger.warn(`Login failed: Invalid credentials for ${normalizedEmail}`, {
        context: AuthService.name,
        ip,
        ...(user && { userId: user.id }),
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.clearFailedLoginAttempts(normalizedEmail, ip);
    this.assertAccountActive(user, 'Login failed');

    return user;
  }

  private loginFailureKey(email: string, ip?: string): string {
    return ip ? `auth:login-fail:${email}:${ip}` : `auth:login-fail:${email}`;
  }

  private async isLoginLockedOut(email: string, ip?: string): Promise<boolean> {
    const count = await this.cache.get<number>(this.loginFailureKey(email, ip));
    return (count ?? 0) >= this.MAX_FAILED_LOGIN_ATTEMPTS;
  }

  async isCaptchaRequiredForLogin(email?: string, ip?: string): Promise<boolean> {
    if (!email) {
      return false;
    }
    const normalizedEmail = email.toLowerCase().trim();
    const count = await this.cache.get<number>(this.loginFailureKey(normalizedEmail, ip));
    return (count ?? 0) >= this.ADAPTIVE_CAPTCHA_THRESHOLD;
  }

  private async recordFailedLoginAttempt(email: string, ip?: string): Promise<void> {
    const key = this.loginFailureKey(email, ip);
    const count = (await this.cache.get<number>(key)) ?? 0;
    await this.cache.set(key, count + 1, this.FAILED_LOGIN_WINDOW_MS);
  }

  private async clearFailedLoginAttempts(email: string, ip?: string): Promise<void> {
    await this.cache.del(this.loginFailureKey(email, ip));
  }

  private changePasswordFailureCacheKey(userId: string, ip?: string): string {
    return ip
      ? `auth:change-password-fail:${userId}:${ip}`
      : `auth:change-password-fail:${userId}`;
  }

  private async isChangePasswordLockedOut(userId: string, ip?: string): Promise<boolean> {
    const count = await this.cache.get<number>(
      this.changePasswordFailureCacheKey(userId, ip),
    );
    return (count ?? 0) >= this.MAX_FAILED_LOGIN_ATTEMPTS;
  }

  private async recordFailedChangePasswordAttempt(userId: string, ip?: string): Promise<void> {
    const key = this.changePasswordFailureCacheKey(userId, ip);
    const count = (await this.cache.get<number>(key)) ?? 0;
    await this.cache.set(key, count + 1, this.FAILED_LOGIN_WINDOW_MS);
  }

  private async clearFailedChangePasswordAttempts(userId: string, ip?: string): Promise<void> {
    await this.cache.del(this.changePasswordFailureCacheKey(userId, ip));
  }

  setupResponseCookies(
    req: Request,
    res: Response,
    accessToken: string,
    refreshToken: string,
  ): void {
    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.setHeader('Pragma', 'no-cache');

    const accessExpiresIn = this.configService.getOrThrow<string>(
      ENV_KEYS.ACCESS_JWT_EXPIRES_IN,
    );
    const refreshExpiresIn = this.configService.getOrThrow<string>(
      ENV_KEYS.REFRESH_JWT_EXPIRES_IN,
    );

    this.originCookieService.setAuthCookies(
      res,
      req,
      accessToken,
      refreshToken,
      parseDurationToMs(accessExpiresIn),
      parseDurationToMs(refreshExpiresIn),
    );
  }

  clearResponseCookies(req: Request, res: Response): void {
    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.setHeader('Pragma', 'no-cache');

    this.originCookieService.clearAuthCookies(res, req);
  }

  generateOAuthState(origin?: string, entryPath?: string): string {
    const nonce = this.cryptoService.generateUuid();
    void this.cache.set(
      `${AUTH_CACHE_PREFIX.OAUTH_NONCE}:${nonce}`,
      true,
      this.OAUTH_NONCE_TTL_MS,
    );
    const payload: OAuthStatePayload = {
      nonce,
      origin,
      entryPath,
    };
    return this.cryptoService.encodeBase64Url(payload);
  }

  decodeOAuthState(rawState?: string): OAuthStatePayload | null {
    return this.cryptoService.decodeBase64Url<OAuthStatePayload>(rawState);
  }

  async handleOAuthCallback(
    userData: {
      provider: OAuthProvider;
      providerId: string;
      email: string;
      firstName: string;
      lastName: string;
    },
    req: Request,
    res: Response,
    state?: string,
  ): Promise<string> {
    const decodedState = this.decodeOAuthState(state);
    if (!decodedState?.nonce) {
      this.logger.warn('OAuth callback rejected: Missing state nonce', {
        context: AuthService.name,
      });
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }

    const nonceKey = `${AUTH_CACHE_PREFIX.OAUTH_NONCE}:${decodedState.nonce}`;
    const isValidNonce = await this.cache.get<boolean>(nonceKey);
    if (!isValidNonce) {
      this.logger.warn(
        `OAuth callback rejected: Nonce not found or already consumed: ${decodedState.nonce}`,
        { context: AuthService.name },
      );
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }

    // Atomic consumption: invalidate immediately to protect against replay attacks
    await this.cache.del(nonceKey);

    const user = await this.userService.findOrCreateOAuthUser(userData);

    if (user.status === AccountStatus.Deleted) {
      this.logger.warn(`OAuth login failed: User ${user.id} is deleted`, {
        context: AuthService.name,
      });
      throw new UnauthorizedException('Account is no longer accessible');
    }

    const targetOrigin =
      decodedState?.origin ?? this.urlBuilderService.getBaseUrl({ req });
    const targetEntryPath = decodedState?.entryPath;

    const sid = this.cryptoService.generateUuid();
    const accessToken = await this.generateAccessToken({
      id: user.id,
      email: user.email,
    });
    const refreshToken = await this.generateRefreshToken({
      id: user.id,
      email: user.email,
      sid,
    });

    const refreshTokenHash = this.cryptoService.hashToken(refreshToken);
    await this.createSession(user.id, sid, refreshTokenHash, req);
    await this.userService.updateRefreshTokenHash(user.id, refreshTokenHash);

    const accessExpiresIn = this.configService.getOrThrow<string>(
      ENV_KEYS.ACCESS_JWT_EXPIRES_IN,
    );
    const refreshExpiresIn = this.configService.getOrThrow<string>(
      ENV_KEYS.REFRESH_JWT_EXPIRES_IN,
    );

    const originOrDevPath = targetEntryPath
      ? `${targetOrigin}${targetEntryPath}`
      : targetOrigin;

    this.originCookieService.setAuthCookies(
      res,
      originOrDevPath,
      accessToken,
      refreshToken,
      parseDurationToMs(accessExpiresIn),
      parseDurationToMs(refreshExpiresIn),
    );

    return this.urlBuilderService.getOAuthCallbackUrl(
      { origin: targetOrigin, entryPath: targetEntryPath },
      { status: 'success' },
    );
  }

  async validateRefreshToken(
    userId: string,
    refreshToken: string,
    sidOrIp?: string,
    maybeIp?: string,
  ): Promise<User> {
    const isSidPassed = typeof maybeIp !== 'undefined';
    const sid = isSidPassed ? sidOrIp : undefined;
    const ip = isSidPassed ? maybeIp : sidOrIp;

    const user = await this.userService.findOne(userId);
    if (!user) {
      throw new UnauthorizedException('User not found or no active session');
    }

    this.assertAccountActive(user, 'Session renewal failed');

    // 1. Multi-device Redis session check if sid is present
    if (sid) {
      const session = await this.getSession(userId, sid);
      const incomingHash = this.cryptoService.hashToken(refreshToken);

      if (session) {
        const isDirectMatch = this.cryptoService.compareTokenHash(
          refreshToken,
          session.tokenHash,
        );

        if (isDirectMatch) {
          return user;
        }
      }

      // 2. Check 30-second Grace Window (for network jitter / concurrent tabs)
      const graceToken = await this.cache.get<CachedGraceToken>(
        this.graceTokenKey(incomingHash),
      );

      if (graceToken) {
        return user;
      }

      // 3. Hash mismatch and not in grace period => Potential token theft / replay
      if (session) {
        this.logger.warn(
          `Refresh token reuse or compromise detected for user ${userId}, session ${sid}`,
          {
            context: AuthService.name,
            userId,
            ip,
          },
        );
        await this.revokeSession(userId, sid);
      }

      throw new UnauthorizedException('Invalid or expired refresh token session');
    }

    // Fallback for legacy single-device tokens without sid
    if (!user.refreshTokenHash) {
      throw new UnauthorizedException('User not found or no active session');
    }

    const isValid = this.cryptoService.compareTokenHash(
      refreshToken,
      user.refreshTokenHash,
    );

    if (!isValid) {
      this.logger.warn(`Refresh failed: Token reuse or mismatch detected for user ${userId}`, {
        context: AuthService.name,
        userId,
        ip,
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    return user;
  }

  async refreshTokens(
    user: User,
    reqOrIp?: Request | string,
  ): Promise<RefreshTokenResponse> {
    const req = typeof reqOrIp === 'object' && reqOrIp !== null ? reqOrIp : undefined;
    const ip = typeof reqOrIp === 'string' ? reqOrIp : req?.ip;
    const refreshToken = req
      ? this.originCookieService.getRefreshTokenFromRequest(req)
      : undefined;

    if (!refreshToken) {
      if (!user.refreshTokenHash) {
        throw new UnauthorizedException('No active refresh token found');
      }
      const payload: Omit<TokenPayload, 'type'> = {
        id: user.id,
        email: user.email,
      };
      const accessToken = await this.generateAccessToken(payload);
      const newRefreshToken = await this.generateRefreshToken(payload);
      const newHash = this.cryptoService.hashToken(newRefreshToken);
      await this.userService.rotateRefreshTokenHash(user.id, user.refreshTokenHash, newHash);
      return { accessToken, refreshToken: newRefreshToken, user: { id: user.id } };
    }

    const incomingHash = this.cryptoService.hashToken(refreshToken);

    // 1. Check if within 30-second grace window (replay cached tokens to avoid desync across tabs)
    const cachedGrace = await this.cache.get<CachedGraceToken>(
      this.graceTokenKey(incomingHash),
    );
    if (cachedGrace) {
      this.logger.info(`Serving refresh from active grace window for user ${user.id}`, {
        context: AuthService.name,
        userId: user.id,
        ip,
      });
      return {
        accessToken: cachedGrace.accessToken,
        refreshToken: cachedGrace.refreshToken,
        user: { id: user.id },
      };
    }

    let sid: string | undefined;
    try {
      const decoded = this.jwtService.decode<TokenPayload>(refreshToken);
      sid = decoded?.sid;
    } catch {
      // Decode fallback
    }

    const effectiveSid = sid ?? this.cryptoService.generateUuid();
    const payload: Omit<TokenPayload, 'type'> = {
      id: user.id,
      email: user.email,
      sid: effectiveSid,
    };

    const accessToken = await this.generateAccessToken({ id: user.id, email: user.email });
    const newRefreshToken = await this.generateRefreshToken(payload);
    const newHash = this.cryptoService.hashToken(newRefreshToken);

    const session = await this.getSession(user.id, effectiveSid);
    const ttl = this.getRefreshSessionTtlMs();

    const updatedSession: DeviceSession = {
      sid: effectiveSid,
      userId: user.id,
      tokenHash: newHash,
      userAgent: typeof req?.headers['user-agent'] === 'string' ? req.headers['user-agent'] : session?.userAgent,
      ip: ip ?? session?.ip,
      createdAt: session?.createdAt ?? Date.now(),
      lastActiveAt: Date.now(),
    };

    await this.cache.set(this.sessionKey(user.id, effectiveSid), updatedSession, ttl);

    const sessionIds = (await this.cache.get<string[]>(this.userSessionsKey(user.id))) ?? [];
    if (!sessionIds.includes(effectiveSid)) {
      sessionIds.push(effectiveSid);
      await this.cache.set(this.userSessionsKey(user.id), sessionIds, ttl);
    }

    // Store in 30-second grace cache to absorb network retries / race conditions
    const graceToken: CachedGraceToken = {
      accessToken,
      refreshToken: newRefreshToken,
    };
    await this.cache.set(this.graceTokenKey(incomingHash), graceToken, this.GRACE_PERIOD_TTL_MS);

    if (user.refreshTokenHash) {
      await this.userService.rotateRefreshTokenHash(user.id, user.refreshTokenHash, newHash);
    } else {
      await this.userService.updateRefreshTokenHash(user.id, newHash);
    }

    this.logger.info(`Tokens refreshed successfully for user ${user.id}, session ${effectiveSid}`, {
      context: AuthService.name,
      userId: user.id,
      ip,
    });

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
      },
    };
  }

  private async createSession(
    userId: string,
    sid: string,
    tokenHash: string,
    req?: Request,
  ): Promise<void> {
    const ttl = this.getRefreshSessionTtlMs();
    const session: DeviceSession = {
      sid,
      userId,
      tokenHash,
      userAgent: typeof req?.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      ip: req?.ip,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };

    await this.cache.set(this.sessionKey(userId, sid), session, ttl);

    const sessionIds = (await this.cache.get<string[]>(this.userSessionsKey(userId))) ?? [];
    if (!sessionIds.includes(sid)) {
      sessionIds.push(sid);
      await this.cache.set(this.userSessionsKey(userId), sessionIds, ttl);
    }
  }

  private async getSession(userId: string, sid: string): Promise<DeviceSession | null> {
    const session = await this.cache.get<DeviceSession>(this.sessionKey(userId, sid));
    return session ?? null;
  }

  async revokeSession(userId: string, sid: string): Promise<void> {
    await this.cache.del(this.sessionKey(userId, sid));
    const sessionIds = (await this.cache.get<string[]>(this.userSessionsKey(userId))) ?? [];
    const remaining = sessionIds.filter((id) => id !== sid);
    const ttl = this.getRefreshSessionTtlMs();
    if (remaining.length > 0) {
      await this.cache.set(this.userSessionsKey(userId), remaining, ttl);
    } else {
      await this.cache.del(this.userSessionsKey(userId));
    }
  }

  async revokeAllSessions(userId: string, exceptSid?: string): Promise<void> {
    const sessionIds = (await this.cache.get<string[]>(this.userSessionsKey(userId))) ?? [];
    const remaining: string[] = [];

    for (const sid of sessionIds) {
      if (exceptSid && sid === exceptSid) {
        remaining.push(sid);
      } else {
        await this.cache.del(this.sessionKey(userId, sid));
      }
    }

    const ttl = this.getRefreshSessionTtlMs();
    if (remaining.length > 0) {
      await this.cache.set(this.userSessionsKey(userId), remaining, ttl);
    } else {
      await this.cache.del(this.userSessionsKey(userId));
    }

    if (!exceptSid) {
      await this.userService.updateRefreshTokenHash(userId, null);
    }
  }

  async revokeOtherSessions(userId: string, currentRefreshToken?: string): Promise<void> {
    let currentSid: string | undefined;
    if (currentRefreshToken) {
      try {
        const payload = this.jwtService.decode<TokenPayload>(currentRefreshToken);
        currentSid = payload?.sid;
      } catch {}
    }
    await this.revokeAllSessions(userId, currentSid);
  }

  async listUserSessions(userId: string, currentRefreshToken?: string): Promise<SessionResponseDto[]> {
    let currentSid: string | undefined;
    if (currentRefreshToken) {
      try {
        const payload = this.jwtService.decode<TokenPayload>(currentRefreshToken);
        currentSid = payload?.sid;
      } catch {}
    }
    const sessionIds = (await this.cache.get<string[]>(this.userSessionsKey(userId))) ?? [];

    if (sessionIds.length === 0) {
      return [];
    }

    const rawSessions = await Promise.all(
      sessionIds.map((sid) => this.cache.get<DeviceSession>(this.sessionKey(userId, sid))),
    );

    const sessions: SessionResponseDto[] = [];
    const validSessionIds: string[] = [];

    for (const session of rawSessions) {
      if (session) {
        validSessionIds.push(session.sid);
        sessions.push({
          sid: session.sid,
          userAgent: session.userAgent,
          ip: session.ip,
          createdAt: new Date(session.createdAt).toISOString(),
          lastActiveAt: new Date(session.lastActiveAt).toISOString(),
          isCurrent: session.sid === currentSid,
        });
      }
    }

    if (validSessionIds.length !== sessionIds.length) {
      const ttl = this.getRefreshSessionTtlMs();
      if (validSessionIds.length > 0) {
        await this.cache.set(this.userSessionsKey(userId), validSessionIds, ttl);
      } else {
        await this.cache.del(this.userSessionsKey(userId));
      }
    }

    return sessions;
  }

  async removeRefreshToken(userId: string): Promise<void> {
    await this.userService.updateRefreshTokenHash(userId, null);
  }

  async logout(refreshToken?: string): Promise<{ message: string }> {
    if (!refreshToken) {
      this.logger.warn('Logout requested without refresh token', {
        context: AuthService.name,
      });
      return { message: 'Logged out' };
    }

    try {
      const payload = this.jwtService.decode<TokenPayload>(refreshToken);
      if (payload?.id) {
        if (payload.sid) {
          await this.revokeSession(payload.id, payload.sid);
        } else {
          await this.removeRefreshToken(payload.id);
        }
        this.logger.info(`User ${payload.id} session revoked successfully`, {
          context: AuthService.name,
        });
      }
    } catch {
      this.logger.warn('Logout token decoding failed; cookies already cleared', {
        context: AuthService.name,
      });
    }

    return { message: 'Logged out successfully' };
  }

  async getProfile(userId: string): Promise<ProfileResponse> {
    const user = await this.userService.findOne(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    this.assertAccountActive(user, 'Profile fetch failed');

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: user.status,
        passwordLastUpdated: user.passwordLastUpdated,
        profilePicKey: user.profilePicKey,
        profilePicUrl: user.profilePicUrl,
        authProvider: user.authProvider,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    };
  }

  async forgotPassword(
    email: string,
    req: Request,
  ): Promise<{ message: string }> {
    const normalizedEmail = email.toLowerCase().trim();

    const user = await this.findActiveUserByEmail(normalizedEmail);
    if (!user) {
      this.logger.warn(`Forgot password: User ${normalizedEmail} does not exist or is inactive`, {
        context: AuthService.name,
        ip: req.ip,
      });
      return {
        message:
          'If the email is registered, password reset instructions have been dispatched.',
      };
    }

    const resetExpiresInSec = this.getExpiresInSeconds(
      ENV_KEYS.PASSWORD_RESET_TOKEN_EXPIRES_IN,
    );

    const resetToken = await this.jwtService.signAsync(
      {
        id: user.id,
        email: user.email,
        type: TokenType.PasswordReset,
        resetTokenVersion: user.resetTokenVersion,
      },
      {
        secret: this.configService.getOrThrow<string>(
          ENV_KEYS.JWT_PASSWORD_RESET_SECRET,
        ),
        expiresIn: resetExpiresInSec,
        algorithm: 'HS256',
      },
    );

    const resetUrl = this.urlBuilderService.getPasswordResetUrl(resetToken, { req });
    const productName = this.configService.getOrThrow<string>(
      ENV_KEYS.PRODUCT_NAME,
    );
    const emailContent = createPasswordResetEmail({
      firstName: user.firstName,
      resetUrl,
      productName,
    });

    if (this.configService.get<string>(ENV_KEYS.NODE_ENV) !== 'production') {
      this.logger.debug(
        `[DEV ONLY] Password reset link for ${user.email}: ${resetUrl}`,
        { context: AuthService.name },
      );
    }

    this.emailService
      .send({
        recipients: [user.email],
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      })
      .then(() => {
        this.logger.info(`Password reset email dispatched for user ${user.id}`, {
          context: AuthService.name,
          userId: user.id,
          ip: req.ip,
        });
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Failed to send password reset email to user ${user.id}`,
          error instanceof Error ? error : String(error),
          { context: AuthService.name },
        );
      });

    return {
      message:
        'If the email is registered, password reset instructions have been dispatched.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, ip?: string): Promise<{ message: string }> {
    let payload: TokenPayload;

    try {
      payload = await this.jwtService.verifyAsync<TokenPayload>(dto.token, {
        secret: this.configService.getOrThrow<string>(
          ENV_KEYS.JWT_PASSWORD_RESET_SECRET,
        ),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired reset token');
    }

    if (payload.type !== TokenType.PasswordReset) {
      throw new UnauthorizedException('Invalid token type for password reset');
    }

    const user = await this.userService.findOne(payload.id);
    if (!user || user.status === AccountStatus.Deleted) {
      throw new UnauthorizedException('User is not eligible for password reset');
    }

    if (payload.resetTokenVersion !== user.resetTokenVersion) {
      this.logger.warn(`Password reset token replay detected for user ${user.id}`, {
        context: AuthService.name,
        userId: user.id,
        ip,
      });
      throw new UnauthorizedException('This reset link has already been used');
    }

    const isSamePassword = user.passwordHash
      ? await this.cryptoService.compare(dto.newPassword, user.passwordHash)
      : false;

    if (isSamePassword) {
      throw new BadRequestException(
        'New password cannot be the same as your current password',
      );
    }

    const newHash = await this.cryptoService.hash(dto.newPassword);

    await this.userService.update(user.id, {
      passwordHash: newHash,
      resetTokenVersion: user.resetTokenVersion + 1,
      passwordLastUpdated: new Date(),
      refreshTokenHash: null,
      status:
        user.status === AccountStatus.Pending
          ? AccountStatus.Active
          : user.status,
    });
    await this.revokeAllSessions(user.id);

    this.logger.info(`Password successfully reset for user ${user.id}`, {
      context: AuthService.name,
      userId: user.id,
      ip,
    });

    return { message: 'Password updated successfully. Please log in.' };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    ip?: string,
  ): Promise<{ message: string }> {
    if (await this.isChangePasswordLockedOut(userId, ip)) {
      this.logger.warn(`Change password rejected: Locked out for user ${userId}`, {
        context: AuthService.name,
        userId,
        ip,
      });
      throw new HttpException(
        'Too many failed attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.userService.findOne(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.passwordHash) {
      throw new BadRequestException(
        'Account was registered using a social provider and has no local password. Please use password reset to set a password.',
      );
    }

    const isCurrentValid = await this.cryptoService.compare(
      dto.currentPassword,
      user.passwordHash,
    );

    if (!isCurrentValid) {
      await this.recordFailedChangePasswordAttempt(userId, ip);
      this.logger.warn(`Change password failed: Incorrect current password for user ${userId}`, {
        context: AuthService.name,
        userId,
        ip,
      });
      throw new BadRequestException('Incorrect current password');
    }

    await this.clearFailedChangePasswordAttempts(userId, ip);

    const isSamePassword = await this.cryptoService.compare(
      dto.newPassword,
      user.passwordHash,
    );

    if (isSamePassword) {
      throw new BadRequestException(
        'New password cannot be the same as your current password',
      );
    }

    const newHash = await this.cryptoService.hash(dto.newPassword);

    await this.userService.update(user.id, {
      passwordHash: newHash,
      passwordLastUpdated: new Date(),
      refreshTokenHash: null,
    });
    await this.revokeAllSessions(user.id);

    this.logger.info(`Password changed successfully for user ${userId}`, {
      context: AuthService.name,
      userId,
      ip,
    });

    return { message: 'Password updated successfully' };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    let payload: TokenPayload;

    try {
      payload = await this.jwtService.verifyAsync<TokenPayload>(token, {
        secret: this.configService.getOrThrow<string>(
          ENV_KEYS.JWT_EMAIL_VERIFICATION_SECRET,
        ),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired verification token');
    }

    if (payload.type !== TokenType.EmailVerification) {
      throw new UnauthorizedException('Invalid token type for email verification');
    }

    const user = await this.userService.findOne(payload.id);
    if (!user || user.status !== AccountStatus.Pending) {
      throw new UnauthorizedException('User is not eligible for email activation');
    }

    await this.userService.update(user.id, {
      status: AccountStatus.Active,
    });

    this.logger.info(`Email verified and user ${user.id} activated`, {
      context: AuthService.name,
    });

    return { message: 'Account verified successfully. You may now log in.' };
  }

  async resendVerification(
    email: string,
    req?: Request,
  ): Promise<{ message: string }> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.userService.findByEmail(normalizedEmail);

    if (!user || user.status !== AccountStatus.Pending) {
      this.logger.warn(`Resend verification ignored: User ${normalizedEmail} is not pending verification`, {
        context: AuthService.name,
        ip: req?.ip,
      });
      return {
        message:
          'If the email is registered and unverified, a verification link has been dispatched.',
      };
    }

    const verificationExpiresInSec = this.getExpiresInSeconds(
      ENV_KEYS.EMAIL_VERIFICATION_TOKEN_EXPIRES_IN,
    );

    const verificationToken = await this.jwtService.signAsync(
      {
        id: user.id,
        email: user.email,
        type: TokenType.EmailVerification,
      },
      {
        secret: this.configService.getOrThrow<string>(
          ENV_KEYS.JWT_EMAIL_VERIFICATION_SECRET,
        ),
        expiresIn: verificationExpiresInSec,
        algorithm: 'HS256',
      },
    );

    const verificationUrl = this.urlBuilderService.getEmailVerificationUrl(
      verificationToken,
      { req },
    );
    const productName = this.configService.getOrThrow<string>(
      ENV_KEYS.PRODUCT_NAME,
    );
    const emailContent = createEmailVerificationEmail({
      firstName: user.firstName,
      verificationUrl,
      productName,
    });

    if (this.configService.get<string>(ENV_KEYS.NODE_ENV) !== 'production') {
      this.logger.debug(
        `[DEV ONLY] Verification link for ${user.email}: ${verificationUrl}`,
        { context: AuthService.name },
      );
    }

    this.emailService
      .send({
        recipients: [user.email],
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      })
      .then(() => {
        this.logger.info(`Verification email dispatched for user ${user.id}`, {
          context: AuthService.name,
          userId: user.id,
          ip: req?.ip,
        });
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Failed to send verification email to user ${user.id}`,
          error instanceof Error ? error : String(error),
          { context: AuthService.name },
        );
      });

    return {
      message:
        'If the email is registered and unverified, a verification link has been dispatched.',
    };
  }
}
