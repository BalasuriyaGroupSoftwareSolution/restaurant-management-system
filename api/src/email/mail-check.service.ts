import { Injectable, Logger } from '@nestjs/common';
import * as dns from 'node:dns/promises';

export const DNS_ERROR_CODE = {
  ENOTFOUND: 'ENOTFOUND',
  NXDOMAIN: 'NXDOMAIN',
  ENODATA: 'ENODATA',
} as const;

export type DnsErrorCode = (typeof DNS_ERROR_CODE)[keyof typeof DNS_ERROR_CODE];

const isDomainNotFound = (code?: string): boolean =>
  code === DNS_ERROR_CODE.ENOTFOUND || code === DNS_ERROR_CODE.NXDOMAIN;

@Injectable()
export class MailCheckService {
  private static instance: MailCheckService | null = null;
  private readonly logger = new Logger(MailCheckService.name);
  private readonly CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  private readonly inFlight = new Map<string, Promise<boolean>>();

  private readonly validDomains = new Map<string, number>([
    ['gmail.com', Infinity],
    ['outlook.com', Infinity],
    ['yahoo.com', Infinity],
  ]);

  constructor() {
    MailCheckService.instance = this;
  }

  public static getInstance(): MailCheckService {
    if (!MailCheckService.instance) {
      MailCheckService.instance = new MailCheckService();
    }
    return MailCheckService.instance;
  }

  extractDomain(domainOrEmail: string): string | null {
    const trimmed = domainOrEmail.trim().toLowerCase();
    const atIndex = trimmed.lastIndexOf('@');
    const domain = atIndex === -1 ? trimmed : trimmed.slice(atIndex + 1);
    return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.') ? domain : null;
  }

  async isDomainDeliverable(domainOrEmail: string): Promise<boolean> {
    const domain = this.extractDomain(domainOrEmail);
    if (!domain) {
      return false;
    }

    const expiresAt = this.validDomains.get(domain);
    if (expiresAt !== undefined) {
      if (expiresAt > Date.now()) {
        return true;
      }
      this.validDomains.delete(domain);
    }

    const pending = this.inFlight.get(domain);
    if (pending) {
      return pending;
    }

    const promise = this.resolveAndCache(domain);
    this.inFlight.set(domain, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(domain);
    }
  }

  private async resolveAndCache(domain: string): Promise<boolean> {
    const isValid = await this.resolveMailHost(domain);
    if (isValid) {
      this.validDomains.set(domain, Date.now() + this.CACHE_TTL_MS);
    }
    return isValid;
  }

  private async resolveMailHost(domain: string): Promise<boolean> {
    try {
      const mxRecords = await dns.resolveMx(domain);
      if (mxRecords.length > 0) {
        return true;
      }
    } catch (error: unknown) {
      const err = error as NodeJS.ErrnoException;
      if (isDomainNotFound(err.code)) {
        return false;
      }
    }

    try {
      const aRecords = await dns.resolve4(domain);
      return Boolean(aRecords && aRecords.length > 0);
    } catch (fallbackError: unknown) {
      const err = fallbackError as NodeJS.ErrnoException;
      if (isDomainNotFound(err.code) || err.code === DNS_ERROR_CODE.ENODATA) {
        return false;
      }
      this.logger.warn(`Transient DNS lookup error for ${domain}: ${err.message}`);
      return true;
    }
  }
}
