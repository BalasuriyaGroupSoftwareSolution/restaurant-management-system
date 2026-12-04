import { isIPv4 } from 'node:net';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { ENV_KEYS } from '../../config/env.keys.js';

export function normalizeOrigin(urlOrOrigin: string): string {
  try {
    return new URL(urlOrOrigin).origin;
  } catch {
    return urlOrOrigin.replace(/\/+$/, '');
  }
}

export function getAllowedOrigins(configService: ConfigService): string[] {
  const raw = configService.get<string>(ENV_KEYS.ALLOWED_ORIGINS) ?? '';
  return raw
    .split(',')
    .map((item) => normalizeOrigin(item.trim()))
    .filter((item) => item.length > 0);
}

export function getDevEntryPaths(
  configService: ConfigService,
  isProduction: boolean,
): string[] {
  if (isProduction) {
    return [];
  }

  const raw = configService.get<string>(ENV_KEYS.DEV_ENTRY_PATHS) ?? '';
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
}

export function extractPathname(
  originOrReq?: string | Request,
): string | undefined {
  if (!originOrReq) {
    return undefined;
  }

  if (typeof originOrReq !== 'string') {
    const referer = originOrReq.headers.referer;
    if (!referer) {
      return undefined;
    }
    try {
      return new URL(referer).pathname;
    } catch {
      return referer;
    }
  }

  if (originOrReq.includes('/')) {
    try {
      return new URL(originOrReq).pathname;
    } catch {
      return originOrReq;
    }
  }

  return undefined;
}

export function matchDevPath(
  pathname: string | undefined,
  devPaths: readonly string[],
): string | undefined {
  if (!pathname || devPaths.length === 0) {
    return undefined;
  }

  return devPaths.find((path) => pathname.startsWith(path));
}

export function isLocalOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);

    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '[::1]'
    ) {
      return true;
    }

    if (isIPv4(hostname)) {
      return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname);
    }

    return false;
  } catch {
    return false;
  }
}

export function isOriginAllowed(
  origin: string,
  allowedOrigins: Set<string> | readonly string[],
  isProduction: boolean,
): boolean {
  const normalized = normalizeOrigin(origin);

  const isInAllowList =
    allowedOrigins instanceof Set
      ? allowedOrigins.has(normalized)
      : allowedOrigins.includes(normalized);

  if (isInAllowList) {
    return true;
  }

  if (!isProduction && isLocalOrigin(normalized)) {
    return true;
  }

  return false;
}
