import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Validate, ValidateIf } from 'class-validator';
import { StaffRole } from '@dineflow/shared-types';
import { IsPin } from '../validators.js';

export class CreateStaffDto {
  @IsString()
  @Length(1, 100)
  displayName!: string;

  @IsIn(Object.values(StaffRole))
  role!: StaffRole;

  /** Leave out (or null) for staff who work in every branch. */
  @IsOptional()
  @IsString()
  branchId?: string | null;

  /** Links an existing DineFlow login so this person can use the dashboard. */
  @IsOptional()
  @IsEmail()
  userEmail?: string;
}

export class UpdateStaffDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  displayName?: string;

  @IsOptional()
  @IsIn(Object.values(StaffRole))
  role?: StaffRole;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class SetPinDto {
  @IsString()
  @Validate(IsPin)
  pin!: string;
}
