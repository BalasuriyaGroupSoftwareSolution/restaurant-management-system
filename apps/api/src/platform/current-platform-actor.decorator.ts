import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { PlatformActor, RequestWithPlatform } from './platform-admin.guard.js';

/** The platform admin making the request. Only on @PlatformScoped() routes. */
export const CurrentPlatformActor = createParamDecorator((_: unknown, context: ExecutionContext): PlatformActor => {
  const actor = context.switchToHttp().getRequest<RequestWithPlatform>().platformActor;
  if (!actor) throw new Error('CurrentPlatformActor used on a route without @PlatformScoped()');
  return actor;
});
