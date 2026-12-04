import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ENV_KEYS } from '../../config/env.keys.js';
import type { TokenPayload } from '../interfaces/token-payload.interface.js';
import { TokenType } from '../enums/token-type.enum.js';
import { UserService } from '../../user-domain/user/user.service.js';
import type { User } from '../../user-domain/user/interfaces/user.interface.js';
import { AccountStatus } from '../../user-domain/user/enums/account-status.enum.js';

export const JWT_STRATEGY_NAME = 'jwt';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, JWT_STRATEGY_NAME) {
  constructor(
    private readonly configService: ConfigService,
    private readonly usersService: UserService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configService.getOrThrow<string>(ENV_KEYS.JWT_ACCESS_SECRET),
      algorithms: ['HS256'],
    });
  }

  async validate(payload: TokenPayload): Promise<User> {
    if (payload.type !== TokenType.Access) {
      throw new UnauthorizedException('Invalid token type');
    }

    const user = await this.usersService.findOne(payload.id);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (user.status !== AccountStatus.Active) {
      throw new UnauthorizedException('Account is inactive or pending verification');
    }

    return user;
  }
}
