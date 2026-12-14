import { applyDecorators, Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { IsIn, IsISO8601, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { StaffTimeService } from './staff-time.service.js';
import { assertTenantWideAccess } from '../tenancy/context/roles.js';

/** Managers (and the accountant for reading), with the given module. */
const People = (feature: string, ...extra: StaffRole[]) =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, ...extra]), SetMetadata(REQUIRED_FEATURES_KEY, [feature]), UseGuards(TenantContextGuard, FeatureGuard));

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

export class AttendanceDto {
  @IsOptional() @Matches(ID) staffMemberId?: string;
  @IsISO8601() clockInAt!: string;
  @IsOptional() @IsISO8601() clockOutAt?: string | null;
  @IsString() @MaxLength(300) reason!: string;
}
export class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}
export class RosterShiftDto {
  @Matches(ID) staffMemberId!: string;
  @Matches(DATE) date!: string;
  @Matches(TIME) startTime!: string;
  @Matches(TIME) endTime!: string;
  @IsOptional() @IsInt() @Min(0) @Max(600) breakMinutes?: number;
  @IsOptional() @IsString() @MaxLength(120) note?: string | null;
}
export class CopyWeekDto {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
}

export class LeaveDto {
  @Matches(ID) staffMemberId!: string;
  @IsIn(['ANNUAL', 'CASUAL', 'SICK', 'UNPAID', 'OTHER']) kind!: 'ANNUAL' | 'CASUAL' | 'SICK' | 'UNPAID' | 'OTHER';
  @Matches(DATE) fromDate!: string;
  @Matches(DATE) toDate!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.5) @Max(366) days?: number;
  @IsOptional() @IsString() @MaxLength(300) reason?: string | null;
}
export class StaffPolicyDto {
  @IsOptional() @IsInt() @Min(60) @Max(1440) dailyOvertimeAfterMinutes!: number | null;
  @IsOptional() @IsInt() @Min(60) @Max(10080) weeklyOvertimeAfterMinutes!: number | null;
  @IsInt() @Min(0) @Max(100_000_00) mealAllowancePerDayMinor!: number;
}
export class StaffMealDto {
  @Matches(ID) staffMemberId!: string;
  @Matches(DATE) date!: string;
  @IsInt() @Min(1) @Max(100_000_00) valueMinor!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
export class LeaveDecisionDto {
  @IsIn(['APPROVED', 'REJECTED', 'CANCELLED']) status!: 'APPROVED' | 'REJECTED' | 'CANCELLED';
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

/** Attendance, rosters, leave and the payroll export (Phase 4). */
@Controller()
export class StaffTimeController {
  constructor(private readonly time: StaffTimeService) {}

  @Get('branches/:branchId/attendance')
  @People(FeatureKey.HR_ATTENDANCE, StaffRole.ACCOUNTANT)
  attendance(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.time.attendance(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/attendance')
  @People(FeatureKey.HR_ATTENDANCE)
  add(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: AttendanceDto) {
    return this.time.addEntry(ctx, branchId, { staffMemberId: dto.staffMemberId ?? '', clockInAt: dto.clockInAt, clockOutAt: dto.clockOutAt, reason: dto.reason });
  }

  @Patch('attendance/:id')
  @People(FeatureKey.HR_ATTENDANCE)
  correct(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AttendanceDto) {
    return this.time.correct(ctx, id, dto);
  }

  @Post('attendance/:id/void')
  @HttpCode(204)
  @People(FeatureKey.HR_ATTENDANCE)
  async void(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    await this.time.voidEntry(ctx, id, dto.reason);
  }

  @Get('branches/:branchId/roster')
  @People(FeatureKey.HR_ROSTERING, StaffRole.ACCOUNTANT)
  week(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('week') week: string) {
    return this.time.week(ctx, branchId, week);
  }

  @Post('branches/:branchId/roster/shifts')
  @People(FeatureKey.HR_ROSTERING)
  createShift(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: RosterShiftDto) {
    return this.time.saveShift(ctx, branchId, null, dto);
  }

  @Put('branches/:branchId/roster/shifts/:id')
  @People(FeatureKey.HR_ROSTERING)
  updateShift(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Param('id') id: string, @Body() dto: RosterShiftDto) {
    return this.time.saveShift(ctx, branchId, id, dto);
  }

  @Delete('roster/shifts/:id')
  @HttpCode(204)
  @People(FeatureKey.HR_ROSTERING)
  async deleteShift(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.time.deleteShift(ctx, id);
  }

  @Post('branches/:branchId/roster/publish')
  @People(FeatureKey.HR_ROSTERING)
  publish(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('week') week: string) {
    return this.time.publish(ctx, branchId, week);
  }

  @Post('branches/:branchId/roster/copy')
  @People(FeatureKey.HR_ROSTERING)
  copy(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: CopyWeekDto) {
    return this.time.copyWeek(ctx, branchId, dto.from, dto.to);
  }

  @Get('branches/:branchId/leave')
  @People(FeatureKey.HR_BASIC, StaffRole.ACCOUNTANT)
  leave(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.time.leave(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/leave')
  @People(FeatureKey.HR_BASIC)
  requestLeave(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: LeaveDto) {
    return this.time.requestLeave(ctx, branchId, dto);
  }

  @Post('leave/:id/decision')
  @People(FeatureKey.HR_BASIC)
  decideLeave(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: LeaveDecisionDto) {
    return this.time.decideLeave(ctx, id, dto.status, dto.note);
  }

  @Get('staff-policy')
  @People(FeatureKey.HR_ATTENDANCE, StaffRole.ACCOUNTANT)
  policy(@CurrentTenant() ctx: TenantContext) {
    return this.time.policy(ctx);
  }

  @Put('staff-policy')
  @People(FeatureKey.HR_ATTENDANCE)
  setPolicy(@CurrentTenant() ctx: TenantContext, @Body() dto: StaffPolicyDto) {
    assertTenantWideAccess(ctx);
    return this.time.setPolicy(ctx, { dailyOvertimeAfterMinutes: dto.dailyOvertimeAfterMinutes ?? null, weeklyOvertimeAfterMinutes: dto.weeklyOvertimeAfterMinutes ?? null, mealAllowancePerDayMinor: dto.mealAllowancePerDayMinor });
  }

  @Get('branches/:branchId/staff-meals')
  @People(FeatureKey.HR_ATTENDANCE, StaffRole.ACCOUNTANT)
  meals(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.time.meals(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/staff-meals')
  @People(FeatureKey.HR_ATTENDANCE)
  addMeal(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: StaffMealDto) {
    return this.time.addMeal(ctx, branchId, dto);
  }

  @Post('staff-meals/:id/reverse')
  @People(FeatureKey.HR_ATTENDANCE)
  reverseMeal(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.time.reverseMeal(ctx, id, dto.reason);
  }

  @Get('branches/:branchId/payroll')
  @People(FeatureKey.HR_ATTENDANCE, StaffRole.ACCOUNTANT)
  payroll(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.time.payroll(ctx, branchId, from, to);
  }

  /** Hours and leave per person for the restaurant's own payroll; DineFlow does not work out pay. */
  @Get('branches/:branchId/payroll.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="dineflow-payroll-hours.csv"')
  @People(FeatureKey.HR_ATTENDANCE, StaffRole.ACCOUNTANT)
  payrollCsv(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.time.payrollCsv(ctx, branchId, from, to);
  }
}
