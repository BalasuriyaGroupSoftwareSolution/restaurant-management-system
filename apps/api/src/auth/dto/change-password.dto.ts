import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  PASSWORD_PATTERN_REGEX,
  PASSWORD_PATTERN_MESSAGE,
} from '../../common/utils/password.util.js';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1, { message: 'Current password is required' })
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MaxLength(128, { message: 'Password cannot exceed 128 characters' })
  @Matches(PASSWORD_PATTERN_REGEX, { message: PASSWORD_PATTERN_MESSAGE })
  newPassword!: string;
}
