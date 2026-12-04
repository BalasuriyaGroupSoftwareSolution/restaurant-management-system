import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { DEVICE_AUTH_SCHEME } from '@dineflow/shared-types';
import { TerminalService } from './terminal.service.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';

export type RequestWithTerminal = Request & { terminal?: TerminalEntity };

/**
 * Authenticates a paired POS terminal from `Authorization: Device <terminalId>.<secret>`.
 * Routes using it must also be @Public(), because they carry no user cookie.
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(private readonly terminals: TerminalService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithTerminal>();
    const credential = parseDeviceAuthorization(req.headers.authorization);
    const terminal = credential
      ? await this.terminals.authenticateDevice(credential.terminalId, credential.secret)
      : null;
    if (!terminal) {
      throw new UnauthorizedException('Invalid device credentials');
    }
    req.terminal = terminal;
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
