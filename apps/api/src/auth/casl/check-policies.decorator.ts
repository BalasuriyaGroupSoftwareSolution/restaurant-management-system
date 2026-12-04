import { SetMetadata, type CustomDecorator } from '@nestjs/common';
import type { Request } from 'express';
import type { AppAbility } from './casl-ability.factory.js';

export type PolicyHandlerCallback = (
  ability: AppAbility,
  request?: Request,
) => boolean;

export const CHECK_POLICIES_KEY = 'check_policy';

export const CheckPolicies = (
  ...handlers: PolicyHandlerCallback[]
): CustomDecorator<string> => SetMetadata(CHECK_POLICIES_KEY, handlers);
