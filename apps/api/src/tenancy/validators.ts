import {
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { isValidPin, isValidTimeZone } from '@dineflow/validation';

/** class-validator wrappers around the shared rules in @dineflow/validation. */

@ValidatorConstraint({ name: 'isTimeZone' })
export class IsTimeZone implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidTimeZone(value);
  }
  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be an IANA time zone, e.g. Asia/Colombo`;
  }
}

@ValidatorConstraint({ name: 'isPin' })
export class IsPin implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidPin(value);
  }
  defaultMessage(): string {
    return 'PIN must be 4 to 8 digits and not an obvious sequence like 1234';
  }
}
