import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { TokenPayload } from '../../auth/interfaces/token-payload.interface.js';
import { TenantService } from './tenant.service.js';
import { CreateTenantDto } from './tenant.dto.js';

/** Not tenant-scoped: these routes choose or create the tenant. */
@Controller('tenants')
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  @Post()
  create(@CurrentUser() user: TokenPayload, @Body() dto: CreateTenantDto) {
    return this.tenantService.create(user.id, dto);
  }

  @Get('mine')
  listMine(@CurrentUser() user: TokenPayload) {
    return this.tenantService.listForUser(user.id);
  }
}
