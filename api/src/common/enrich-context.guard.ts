import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { getContext } from './request-context.js';

@Injectable()
export class EnrichContextGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const store = getContext();

    if (store && req.user) {
      store.userId = req.user.id ?? req.user.sub;
    }

    return true;
  }
}

