import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { normalizeCode, TERMINAL_CODE_PATTERN } from '@dineflow/validation';

const toCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeCode(value) : value;

export class CreateTerminalDto {
  @IsString()
  branchId!: string;

  @IsString()
  @Length(1, 80)
  name!: string;

  @Transform(toCode)
  @Matches(TERMINAL_CODE_PATTERN, { message: 'code must be 1-4 letters or digits, e.g. T1' })
  code!: string;
}

export class RenameTerminalDto {
  @IsString()
  @Length(1, 80)
  name!: string;
}

/** Sent by the POS app, not by a logged-in user. */
export class PairTerminalDto {
  @Transform(toCode)
  @Matches(/^[A-Z0-9]{8}$/, { message: 'pairingCode must be the 8-character code from the dashboard' })
  pairingCode!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceLabel?: string;
}

export class TerminalStaffSignInDto {
  @Matches(/^\d{4,8}$/, { message: 'PIN must contain 4 to 8 digits' })
  pin!: string;
}

export class DeactivateTerminalDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
