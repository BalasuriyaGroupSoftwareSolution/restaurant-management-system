import { ArrayUnique, IsArray, IsIn, IsInt, Max, Min } from 'class-validator';
import { ALL_PERMISSIONS, type Permission } from '@dineflow/shared-types';

export class UpdateRolePermissionsDto {
  @IsArray()
  @ArrayUnique()
  @IsIn(ALL_PERMISSIONS, { each: true })
  permissions!: Permission[];

  /** Largest discount this role may give without a manager's PIN. */
  @IsInt()
  @Min(0)
  @Max(100)
  maxDiscountPercent!: number;
}
