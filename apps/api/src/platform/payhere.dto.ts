import { IsBoolean, IsString, Length, Matches, MaxLength } from 'class-validator';

export class PayHereCheckoutDto {
  @IsString()
  @Length(12, 12)
  invoiceId!: string;

  @IsString()
  @Matches(/^[+()\d -]{7,30}$/)
  phone!: string;

  @IsString()
  @Length(3, 160)
  address!: string;

  @IsString()
  @Length(2, 80)
  city!: string;

  @IsString()
  @MaxLength(120)
  country!: string;

  @IsBoolean()
  recurringConsent!: boolean;
}
