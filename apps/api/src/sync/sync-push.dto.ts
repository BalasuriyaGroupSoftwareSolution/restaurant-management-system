import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsISO8601, IsObject, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { SYNC_PUSH_MAX_EVENTS } from '@dineflow/shared-types';

export class SyncPushEventDto {
  @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: 'idempotencyKey must be 8-64 letters, digits, - or _' })
  idempotencyKey!: string;

  @Matches(/^[a-z]+\.[a-z_]+$/, { message: 'type must look like order.created' })
  @MaxLength(48)
  type!: string;

  @IsString()
  @MaxLength(64)
  aggregateId!: string;

  @IsObject()
  payload!: Record<string, unknown>;

  @IsISO8601()
  createdAt!: string;
}

export class SyncPushDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(SYNC_PUSH_MAX_EVENTS)
  @ValidateNested({ each: true })
  @Type(() => SyncPushEventDto)
  events!: SyncPushEventDto[];
}
