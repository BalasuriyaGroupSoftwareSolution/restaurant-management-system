import { Injectable, type ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { AuthService } from '../auth.service.js';

@Injectable()
export class FacebookAuthGuard extends AuthGuard('facebook') {
  constructor(private readonly authService: AuthService) {
    super();
  }

  override getAuthenticateOptions(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const origin = req.query?.origin as string | undefined;
    const entryPath = req.query?.entryPath as string | undefined;
    const existingState = req.query?.state as string | undefined;

    const state =
      existingState ??
      this.authService.generateOAuthState(origin, entryPath);

    return state ? { state } : {};
  }
}
