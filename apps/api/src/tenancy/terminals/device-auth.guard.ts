import { ForbiddenException, Injectable, SetMetadata, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DEVICE_AUTH_SCHEME } from '@dineflow/shared-types';
import { TerminalService } from './terminal.service.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';

export type RequestWithTerminal = Request & { terminal?: TerminalEntity };

const DEVICE_WRITE_KEY = 'dineflow:deviceWrite';

/** Stage 13: a till route that sends data to the cloud. Refused (403, not 401) while the restaurant is suspended. */
export const DeviceWrite = () => SetMetadata(DEVICE_WRITE_KEY, true);

export const TENANT_SUSPENDED_MESSAGE =
  'This restaurant is suspended in DineFlow Cloud. Sales stay saved on this till and upload when it is reactivated.';

/**
 * Authenticates a paired POS terminal from `Authorization: Device <terminalId>.<secret>`.
 * Routes using it must also be @Public(), because they carry no user cookie.
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly terminals: TerminalService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithTerminal>();
    const credential = parseDeviceAuthorization(req.headers.authorization);
    const auth = credential
      ? await this.terminals.authenticateDevice(credential.terminalId, credential.secret)
      : null;
    if (!auth) {
      throw new UnauthorizedException('Invalid device credentials');
    }
    const isWrite = this.reflector.getAllAndOverride<boolean | undefined>(DEVICE_WRITE_KEY, [context.getHandler(), context.getClass()]);
    if (!auth.tenantActive && isWrite) {
      // 403, not 401: the till keeps its data and keeps selling; it retries later.
      throw new ForbiddenException(TENANT_SUSPENDED_MESSAGE);
    }
    req.terminal = auth.terminal;
    return true;
  }
}

export function parseDeviceAuthorization(
  header: string | undefined,
): { terminalId: string; secret: string } | null {
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  if (scheme !== DEVICE_AUTH_SCHEME || !value) return null;
  const dot = value.indexOf('.');
  if (dot <= 0 || dot === value.length - 1) return null;
  return { terminalId: value.slice(0, dot), secret: value.slice(dot + 1) };
}
