import {
  applyDecorators,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { Repository } from 'typeorm';
import { PlatformRole } from '@dineflow/shared-types';
import type { TokenPayload } from '../auth/interfaces/token-payload.interface.js';
import { PlatformAdminEntity } from './entities/platform-admin.entity.js';

export const PLATFORM_ROLES_KEY = 'dineflow:platformRoles';

export interface PlatformActor {
  userId: string;
  role: PlatformRole;
}

export type RequestWithPlatform = Request & { platformActor?: PlatformActor };

/**
 * Runs after the global login guard. Lets in only active Balasuriya Group
 * platform admins, and, where a route asks for it, only SUPER admins.
 * Restaurant roles (OWNER, ADMIN, ...) never count here.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(PlatformAdminEntity)
    private readonly admins: Repository<PlatformAdminEntity>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithPlatform>();
    const user = req.user as TokenPayload | undefined;
    if (!user?.id) {
      throw new UnauthorizedException();
    }
    const admin = await this.admins.findOne({ where: { userId: user.id, active: true } });
    if (!admin) {
      throw new ForbiddenException('Only Balasuriya Group platform admins can use this');
    }
    const roles =
      this.reflector.getAllAndOverride<PlatformRole[] | undefined>(PLATFORM_ROLES_KEY, [context.getHandler(), context.getClass()]) ?? [];
    if (roles.length > 0 && !roles.includes(admin.role)) {
      throw new ForbiddenException('Only a SUPER platform admin can do this');
    }
    req.platformActor = { userId: admin.userId, role: admin.role };
    return true;
  }
}

/** Any active platform admin (SUPPORT or SUPER). Put on the controller. */
export function PlatformScoped() {
  return applyDecorators(UseGuards(PlatformAdminGuard));
}

/** Only SUPER platform admins. Put on routes that change something. */
export function SuperAdminOnly() {
  return SetMetadata(PLATFORM_ROLES_KEY, [PlatformRole.SUPER]);
}
