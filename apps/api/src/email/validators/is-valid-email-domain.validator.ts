import {
  registerDecorator,
  type ValidationOptions,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { MailCheckService } from '../mail-check.service.js';

@ValidatorConstraint({ name: 'IsValidEmailDomain', async: true })
export class IsValidEmailDomainConstraint implements ValidatorConstraintInterface {
  async validate(email: unknown): Promise<boolean> {
    if (typeof email !== 'string' || !email.includes('@')) {
      return false;
    }
    const mailCheckService = MailCheckService.getInstance();
    return mailCheckService.isDomainDeliverable(email);
  }

  defaultMessage(): string {
    return 'The email domain does not exist or cannot receive mail. Please check for typos.';
  }
}

export function IsValidEmailDomain(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsValidEmailDomainConstraint,
    });
  };
}
