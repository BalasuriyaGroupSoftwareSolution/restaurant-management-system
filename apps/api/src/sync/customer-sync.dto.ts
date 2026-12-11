import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class CustomerSyncDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsString()
  @MaxLength(30)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  deliveryAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;
}
