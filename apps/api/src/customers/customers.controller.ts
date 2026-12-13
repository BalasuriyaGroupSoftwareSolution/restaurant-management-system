import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomersService } from './customers.service.js';
import { CreateCustomerDto, CustomerOrdersQueryDto, ListCustomersQueryDto, UpdateCustomerDto } from './customers.dto.js';

/** Customer records for the back office. Access follows the tenant's permission list for each role. */
@Controller('customers')
export class CustomersController {
  constructor(private readonly service: CustomersService) {}

  @Get()
  @TenantPermission(Permission.CUSTOMER_VIEW)
  list(@CurrentTenant() ctx: TenantContext, @Query() q: ListCustomersQueryDto) {
    return this.service.list(ctx, q);
  }

  @Get('summary')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  summary(@CurrentTenant() ctx: TenantContext, @Query('days') days?: string) {
    const d = Number(days ?? 30);
    return this.service.summary(ctx, Number.isInteger(d) && d >= 1 && d <= 365 ? d : 30);
  }

  /** Exact phone match: is this number already saved? 404 when not. */
  @Get('lookup')
  @UseGuards(ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.lookup)
  @TenantPermission(Permission.CUSTOMER_VIEW)
  async lookup(@CurrentTenant() ctx: TenantContext, @Query('phone') phone = '') {
    const found = await this.service.lookup(ctx, phone);
    if (!found) throw new NotFoundException('No customer with this phone number');
    return found;
  }

  @Get(':id')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Get(':id/orders')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  orders(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Query() q: CustomerOrdersQueryDto) {
    return this.service.orders(ctx, id, q);
  }

  @Get(':id/history')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  history(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.history(ctx, id);
  }

  @Post()
  @TenantPermission(Permission.CUSTOMER_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateCustomerDto) {
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantPermission(Permission.CUSTOMER_MANAGE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateCustomerDto) {
    return this.service.update(ctx, id, dto);
  }

  @Post(':id/erase')
  @TenantPermission(Permission.CUSTOMER_MANAGE)
  erase(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.erase(ctx, id);
  }
}
