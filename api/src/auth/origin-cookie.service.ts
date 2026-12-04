import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { ENV_KEYS } from '../config/env.keys.js';
import type { AuthEntryPoint } from './interfaces/auth-entry-point.interface.js';
import {
  normalizeOrigin,
  isLocalOrigin,
  isOriginAllowed,
  getAllowedOrigins,
  getDevEntryPaths,
  extractPathname,
  matchDevPath,
} from '../common/utils/origin.util.js';

@Injectable()
export class OriginCookieService {
  public readonly ACCESS_TOKEN_BASE_NAME = 'accessToken';
  public readonly REFRESH_TOKEN_BASE_NAME = 'refreshToken';

  private readonly entryPoints: AuthEntryPoint[] = [];
  private readonly allowedOrigins: Set<string> = new Set();
  private readonly isProduction: boolean;
  private readonly devPaths: string[] = [];

  constructor(private readonly configService: ConfigService) {
    this.isProduction =
      this.configService.get<string>(ENV_KEYS.NODE_ENV) === 'production';

    this.initializeEntryPoints();
  }

  private initializeEntryPoints(): void {
    const origins = getAllowedOrigins(this.configService);
    const rawPrefixes =
      this.configService.get<string>(ENV_KEYS.AUTH_COOKIE_PREFIXES) ?? '';

    const prefixes = rawPrefixes.split(',').map((item) => item.trim());

    origins.forEach((normalizedOrigin) => {
      this.allowedOrigins.add(normalizedOrigin);
    });

    const devPaths = getDevEntryPaths(this.configService, this.isProduction);
    this.devPaths.push(...devPaths);

    if (this.devPaths.length > 0) {
      this.devPaths.forEach((devPath, index) => {
        const cookiePrefix = prefixes[index] ?? '';
        this.entryPoints.push({
          origin: origins[0] ?? '',
          cookiePrefix,
          devPath,
        });
      });
      return;
    }

    origins.forEach((normalizedOrigin, index) => {
      const cookiePrefix = prefixes[index] ?? '';
      this.entryPoints.push({ origin: normalizedOrigin, cookiePrefix });
    });
  }

  public normalizeOrigin(urlOrOrigin: string): string {
    return normalizeOrigin(urlOrOrigin);
  }

  public isLocal(origin: string): boolean {
    return isLocalOrigin(origin);
  }

  public getAllowedRequestOrigin(req: Request): string {
    const headerOrigin = req.headers.origin;
    const headerReferer = req.headers.referer;
    const isStateChanging =
      req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';

    const rawOrigin =
      typeof headerOrigin === 'string' && headerOrigin.length > 0
        ? headerOrigin
        : !isStateChanging &&
            typeof headerReferer === 'string' &&
            headerReferer.length > 0
          ? headerReferer
          : undefined;

    if (!rawOrigin) {
      throw new UnauthorizedException(
        isStateChanging
          ? 'Request origin header is required for state-changing operations'
          : 'Request origin or referer header is required',
      );
    }

    const normalized = normalizeOrigin(rawOrigin);

    if (isOriginAllowed(normalized, this.allowedOrigins, this.isProduction)) {
      return normalized;
    }

    throw new UnauthorizedException(`Origin ${normalized} is not allowed`);
  }

  public getCookiePrefix(originOrReq?: string | Request): string {
    if (!originOrReq) {
      return this.entryPoints[0]?.cookiePrefix ?? '';
    }

    if (typeof originOrReq !== 'string') {
      this.getAllowedRequestOrigin(originOrReq);
    }

    if (!this.isProduction && this.devPaths.length > 0) {
      const refererPath = extractPathname(originOrReq);
      const matchedDevPath = matchDevPath(refererPath, this.devPaths);

      if (matchedDevPath) {
        const matchingEntry = this.entryPoints.find(
          (ep) => ep.devPath === matchedDevPath,
        );
        if (matchingEntry) {
          return matchingEntry.cookiePrefix;
        }
      }
    }

    const originString =
      typeof originOrReq === 'string'
        ? originOrReq
        : this.getAllowedRequestOrigin(originOrReq);

    const normalized = normalizeOrigin(originString);
    const entry = this.entryPoints.find((ep) => ep.origin === normalized);

    if (entry) {
      return entry.cookiePrefix;
    }

    return this.entryPoints[0]?.cookiePrefix ?? '';
  }

  public getAccessTokenCookieName(originOrReq?: string | Request): string {
    return `${this.getCookiePrefix(originOrReq)}${this.ACCESS_TOKEN_BASE_NAME}`;
  }

  public getRefreshTokenCookieName(originOrReq?: string | Request): string {
    return `${this.getCookiePrefix(originOrReq)}${this.REFRESH_TOKEN_BASE_NAME}`;
  }

  public getCookieOptions(additionalOptions?: { maxAge?: number }) {
    const secure = this.isProduction;
    const sameSite: 'none' | 'lax' = secure ? 'none' : 'lax';

    return {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
      ...additionalOptions,
    };
  }

  public setAuthCookies(
    res: Response,
    originOrReq: string | Request,
    accessToken: string,
    refreshToken: string,
    accessMaxAgeMs: number,
    refreshMaxAgeMs: number,
  ): void {
    const atName = this.getAccessTokenCookieName(originOrReq);
    const rtName = this.getRefreshTokenCookieName(originOrReq);

    res.cookie(
      atName,
      accessToken,
      this.getCookieOptions({ maxAge: accessMaxAgeMs }),
    );

    res.cookie(
      rtName,
      refreshToken,
      this.getCookieOptions({ maxAge: refreshMaxAgeMs }),
    );
  }

  public clearAuthCookies(res: Response, originOrReq: string | Request): void {
    const atName = this.getAccessTokenCookieName(originOrReq);
    const rtName = this.getRefreshTokenCookieName(originOrReq);
    const options = this.getCookieOptions();

    res.clearCookie(atName, options);
    res.clearCookie(rtName, options);
  }

  public getRefreshTokenFromRequest(req: Request): string | undefined {
    const rtName = this.getRefreshTokenCookieName(req);
    const cookies = req.cookies as Record<string, string | undefined> | undefined;

    return cookies?.[rtName];
  }

  public getAccessTokenFromRequest(req: Request): string | undefined {
    const atName = this.getAccessTokenCookieName(req);
    const cookies = req.cookies as Record<string, string | undefined> | undefined;

    return cookies?.[atName];
  }
}
