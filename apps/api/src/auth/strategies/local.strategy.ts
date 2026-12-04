import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-local';
import type { Request } from 'express';
import { AuthService } from '../auth.service.js';
import type { User } from '../../user-domain/user/interfaces/user.interface.js';

export const LOCAL_STRATEGY_NAME = 'local';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy, LOCAL_STRATEGY_NAME) {
  constructor(private readonly authService: AuthService) {
    super({
      usernameField: 'userEmail',
      passReqToCallback: true,
    });
  }

  async validate(req: Request, userEmail: string, password: string): Promise<User> {
    return this.authService.verifyUser(userEmail, password, req.ip);
  }
}
