import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { ENV_KEYS } from '../config/env.keys.js';
import { FRONTEND_ROUTES } from './frontend-routes.config.js';
import {
  normalizeOrigin,
  isOriginAllowed,
  getAllowedOrigins,
  getDevEntryPaths,
  extractPathname,
  matchDevPath,
} from '../common/utils/origin.util.js';

export interface UrlBuilderOptions {
  origin?: string;
  entryPath?: string;
  req?: Request;
  targetIndex?: number;
}

export type QueryParamValue = string | number | boolean | undefined | null;

@Injectable()
export class UrlBuilderService {
  private readonly allowedOrigins: Set<string> = new Set();
  private readonly defaultOrigin: string;
  private readonly isProduction: boolean;
  private readonly devPaths: string[] = [];

  constructor(private readonly configService: ConfigService) {
    this.isProduction =
      this.configService.get<string>(ENV_KEYS.NODE_ENV) === 'production';

    const origins = getAllowedOrigins(this.configService);

    if (origins.length === 0) {
      throw new Error('ALLOWED_ORIGINS must contain at least one valid origin');
    }

    origins.forEach((origin) => this.allowedOrigins.add(origin));
    this.defaultOrigin = origins[0];
    this.devPaths = getDevEntryPaths(this.configService, this.isProduction);
  }

  public getBaseUrl(options?: UrlBuilderOptions): string {
    if (options?.origin && options.origin.trim().length > 0) {
      const normalized = normalizeOrigin(options.origin);
      if (isOriginAllowed(normalized, this.allowedOrigins, this.isProduction)) {
        return normalized;
      }
    }

    if (options?.req) {
      const headerOrigin = options.req.headers.origin;
      const headerReferer = options.req.headers.referer;

      if (!this.isProduction && headerReferer && this.devPaths.length > 0) {
        const matchedPath = matchDevPath(extractPathname(headerReferer), this.devPaths);
        if (matchedPath) {
          try {
            return `${new URL(headerReferer).origin}${matchedPath}`;
          } catch {
            // If referer parsing fails, fallback to standard origin check
          }
        }
      }

      const rawOrigin =
        typeof headerOrigin === 'string' && headerOrigin.length > 0
          ? headerOrigin
          : typeof headerReferer === 'string' && headerReferer.length > 0
            ? headerReferer
            : undefined;

      if (rawOrigin) {
        const normalized = normalizeOrigin(rawOrigin);
        if (
          isOriginAllowed(normalized, this.allowedOrigins, this.isProduction)
        ) {
          return normalized;
        }
      }
    }

    if (!this.isProduction && options?.targetIndex !== undefined && this.devPaths[options.targetIndex]) {
      return `${this.defaultOrigin}${this.devPaths[options.targetIndex]}`;
    }

    return this.defaultOrigin;
  }

  public appendQueryParams(
    url: string,
    params?: Record<string, QueryParamValue>,
  ): string {
    if (!params || Object.keys(params).length === 0) {
      return url;
    }

    const cleanParams: Record<string, string> = {};
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        cleanParams[key] = String(value);
      }
    });

    const queryString = new URLSearchParams(cleanParams).toString();
    if (!queryString) {
      return url;
    }

    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}${queryString}`;
  }

  public buildFrontendUrl(
    route: string,
    options?: UrlBuilderOptions,
    queryParams?: Record<string, QueryParamValue>,
  ): string {
    const baseUrl = this.getBaseUrl(options);
    const cleanRoute = route.startsWith('/') ? route.slice(1) : route;
    let path = `/${cleanRoute}`;

    if (options?.entryPath) {
      const cleanEntry = options.entryPath.startsWith('/')
        ? options.entryPath
        : `/${options.entryPath}`;
      path = `${cleanEntry}/${cleanRoute}`;
    }

    const fullUrl = `${baseUrl}${path}`;
    return this.appendQueryParams(fullUrl, queryParams);
  }

  public getOAuthCallbackUrl(
    options?: UrlBuilderOptions,
    queryParams?: Record<string, QueryParamValue>,
  ): string {
    return this.buildFrontendUrl(
      FRONTEND_ROUTES.AUTH_CALLBACK,
      options,
      queryParams,
    );
  }

  public getOAuthLoginUrl(
    options?: UrlBuilderOptions,
    queryParams?: Record<string, QueryParamValue>,
  ): string {
    return this.buildFrontendUrl(
      FRONTEND_ROUTES.AUTH_LOGIN,
      options,
      queryParams,
    );
  }

  public getPasswordResetUrl(
    token: string,
    options?: UrlBuilderOptions,
  ): string {
    return this.buildFrontendUrl(
      FRONTEND_ROUTES.RESET_PASSWORD,
      options,
      { token },
    );
  }

  public getEmailVerificationUrl(
    token: string,
    options?: UrlBuilderOptions,
  ): string {
    return this.buildFrontendUrl(
      FRONTEND_ROUTES.EMAIL_VERIFICATION,
      options,
      { token },
    );
  }
}
