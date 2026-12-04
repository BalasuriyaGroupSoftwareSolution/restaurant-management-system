import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class ForgotPasswordDto {
  @IsEmail({}, { message: 'Invalid email address' })
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsString()
  captchaToken?: string;
}
