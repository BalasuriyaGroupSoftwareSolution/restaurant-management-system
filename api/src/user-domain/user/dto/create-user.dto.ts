import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PASSWORD_PATTERN_REGEX,
  PASSWORD_PATTERN_MESSAGE,
} from '../../../common/utils/password.util.js';
import { IsValidEmailDomain } from '../../../email/validators/is-valid-email-domain.validator.js';

export class CreateUserDto {
  @IsEmail({}, { message: 'Invalid email address' })
  @IsValidEmailDomain()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MaxLength(128, { message: 'Password cannot exceed 128 characters' })
  @Matches(PASSWORD_PATTERN_REGEX, { message: PASSWORD_PATTERN_MESSAGE })
  password!: string;

  @IsString()
  @MinLength(1, { message: 'First name is required' })
  @MaxLength(100)
  firstName!: string;

  @IsString()
  @MinLength(1, { message: 'Last name is required' })
  @MaxLength(100)
  lastName!: string;
}
