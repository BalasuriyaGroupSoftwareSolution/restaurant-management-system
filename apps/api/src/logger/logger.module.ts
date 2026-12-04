import { Module, Global } from '@nestjs/common';
import { WinstonModule } from 'nest-winston';
import { winstonConfig } from '../config/winston.config.js';
import { AppLogger } from './app-logger.service.js';
import { LoggerMiddleware } from './logger.middleware.js';

@Global()
@Module({
  imports: [WinstonModule.forRoot(winstonConfig)],
  providers: [AppLogger, LoggerMiddleware],
  exports: [AppLogger, LoggerMiddleware, WinstonModule],
})
export class LoggerModule {}
