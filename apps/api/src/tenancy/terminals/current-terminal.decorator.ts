import { createParamDecorator, InternalServerErrorException, type ExecutionContext } from '@nestjs/common';
import type { TerminalEntity } from '../entities/terminal.entity.js';
import type { RequestWithTerminal } from './device-auth.guard.js';

/** Injects the terminal authenticated by DeviceAuthGuard. */
export const CurrentTerminal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TerminalEntity => {
    const req = ctx.switchToHttp().getRequest<RequestWithTerminal>();
    if (!req.terminal) {
      throw new InternalServerErrorException('Terminal missing: route needs DeviceAuthGuard');
    }
    return req.terminal;
  },
);
