import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { FilingPeriod } from '@dineflow/shared-types';

export class CreateTaxProfileDto {
  @IsString()
  @Length(2, 200)
  legalName!: string;

  @IsString()
  @Length(5, 400)
  registeredAddress!: string;

  /** Checked against the tenant's country rule in the service (LK: 9 digits). */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  tin?: string | null;

  @IsBoolean()
  vatRegistered!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  vatNumber?: string | null;

  @IsOptional()
  @IsDateString({ strict: true })
  vatRegistrationDate?: string | null;

  @IsOptional()
  @IsIn(Object.values(FilingPeriod))
  filingPeriod?: FilingPeriod;
}

export class UpdateTaxProfileDto extends PartialType(CreateTaxProfileDto) {}
