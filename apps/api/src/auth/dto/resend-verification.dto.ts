import { IsEmail, MaxLength } from 'class-validator';

export class ResendVerificationDto {
  @IsEmail({}, { message: 'Invalid email address' })
  @MaxLength(254)
  email!: string;
}
