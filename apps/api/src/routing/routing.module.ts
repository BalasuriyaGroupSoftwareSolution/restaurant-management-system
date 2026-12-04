import { Global, Module } from '@nestjs/common';
import { UrlBuilderService } from './url-builder.service.js';

@Global()
@Module({
  providers: [UrlBuilderService],
  exports: [UrlBuilderService],
})
export class RoutingModule {}
