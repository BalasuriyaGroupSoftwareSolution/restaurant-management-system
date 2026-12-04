import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { IsValidEmailDomain } from '../../../email/validators/is-valid-email-domain.validator.js';

export class UpdateUserDto {
  @IsOptional()
  @IsEmail({}, { message: 'Invalid email address' })
  @IsValidEmailDomain()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'First name cannot be empty' })
  @MaxLength(100)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Last name cannot be empty' })
  @MaxLength(100)
  lastName?: string;

  @IsOptional()
  @ValidateIf((o: UpdateUserDto) => o.profilePic !== null)
  @IsString()
  profilePic?: string | null;
}
