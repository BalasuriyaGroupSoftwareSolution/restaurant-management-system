import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination-query.dto.js';
import { AccountStatus } from '../enums/account-status.enum.js';
import { UserIncludes } from '../enums/user-includes.enum.js';
import { csvToArray } from '../../../common/utils/query-param.util.js';

export class FindUsersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  firstNameSearch?: string;

  @IsOptional()
  @IsString()
  lastNameSearch?: string;

  @IsOptional()
  @IsString()
  emailSearch?: string;

  @IsOptional()
  @IsEnum(AccountStatus)
  status?: AccountStatus;

  @IsOptional()
  @Transform(({ value }) => csvToArray(value))
  @IsArray()
  @IsIn(Object.values(UserIncludes), { each: true })
  include?: UserIncludes[];
}
