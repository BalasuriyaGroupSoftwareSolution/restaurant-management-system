import { Injectable } from '@nestjs/common';
import {
  type InferSubjects,
  AbilityBuilder,
  createMongoAbility,
  type ExtractSubjectType,
  type MongoAbility,
  detectSubjectType,
} from '@casl/ability';
import { Action } from './action.enum.js';
import type { TokenPayload } from '../interfaces/token-payload.interface.js';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';

export const SUBJECT_ALL = 'all' as const;

export type Subjects =
  | InferSubjects<typeof UserEntity>
  | { __caslSubjectType__: 'UserEntity'; id: string }
  | typeof SUBJECT_ALL;

export type AppAbility = MongoAbility<[Action, Subjects]>;

const EntityMap: Record<string, typeof UserEntity> = {
  UserEntity,
};

@Injectable()
export class CaslAbilityFactory {
  createForUser(user: TokenPayload): AppAbility {
    const builder = new AbilityBuilder<AppAbility>(createMongoAbility);

    // Baseline rule: users can read and update their own user record
    builder.can(Action.Read, UserEntity, { id: user.id });
    builder.can(Action.Update, UserEntity, { id: user.id });

    return builder.build({
      detectSubjectType: (item) => {
        if (
          item &&
          typeof item === 'object' &&
          '__caslSubjectType__' in item &&
          typeof item.__caslSubjectType__ === 'string'
        ) {
          const type = item.__caslSubjectType__;
          return (EntityMap[type] || type) as ExtractSubjectType<Subjects>;
        }
        if (typeof item === 'string') {
          return item as ExtractSubjectType<Subjects>;
        }
        return detectSubjectType(item) as ExtractSubjectType<Subjects>;
      },
    });
  }
}
