import {
  type ExceptionFilter,
  Catch,
  type ArgumentsHost,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { UrlBuilderService } from '../../routing/url-builder.service.js';
import { AppLogger } from '../../logger/app-logger.service.js';
import { CryptoService } from '../../crypto/crypto.service.js';
import type { OAuthStatePayload } from '../interfaces/oauth-state.interface.js';

@Injectable()
@Catch()
export class OAuthExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly urlBuilderService: UrlBuilderService,
    private readonly logger: AppLogger,
    private readonly cryptoService: CryptoService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const errorToLog =
      exception instanceof Error
        ? exception
        : new Error(
            typeof exception === 'object' && exception !== null
              ? JSON.stringify(exception)
              : String(exception),
          );

    this.logger.error('OAuth callback failed', errorToLog, {
      context: OAuthExceptionFilter.name,
      url: req.originalUrl,
    });

    let errorCode = 'oauth_failed';
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (
        status === HttpStatus.UNAUTHORIZED ||
        status === HttpStatus.FORBIDDEN
      ) {
        errorCode = 'access_denied';
      }
    }

    let targetOrigin: string | undefined;
    let targetEntryPath: string | undefined;

    const rawState = req.query.state;
    if (typeof rawState === 'string' && rawState.trim().length > 0) {
      const decoded =
        this.cryptoService.decodeBase64Url<OAuthStatePayload>(rawState);
      if (decoded) {
        targetOrigin = decoded.origin;
        targetEntryPath = decoded.entryPath;
      }
    }

    const redirectUrl = this.urlBuilderService.getOAuthLoginUrl(
      {
        origin: targetOrigin,
        entryPath: targetEntryPath,
        req,
      },
      { error: errorCode },
    );

    res.redirect(redirectUrl);
  }
}
