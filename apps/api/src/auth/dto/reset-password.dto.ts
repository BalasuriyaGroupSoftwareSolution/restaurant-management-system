import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  PASSWORD_PATTERN_REGEX,
  PASSWORD_PATTERN_MESSAGE,
} from '../../common/utils/password.util.js';

export class ResetPasswordDto {
  @IsString()
  @MinLength(1, { message: 'Token is required' })
  token!: string;

  @IsString()
  @MaxLength(128, { message: 'Password cannot exceed 128 characters' })
  @Matches(PASSWORD_PATTERN_REGEX, { message: PASSWORD_PATTERN_MESSAGE })
  newPassword!: string;
}
