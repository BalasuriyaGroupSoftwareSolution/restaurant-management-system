# Routing Module

Location: `src/routing`.
Builds absolute URLs into frontend applications dynamically, eliminating hard-coded frontend hostnames and subpaths across email links, verification tokens, and OAuth redirects.

---

## 1. Overview

Because the template supports multiple frontend domains and Vite dev subpaths dynamically (configured via `ALLOWED_ORIGINS` and `DEV_ENTRY_PATHS`), `UrlBuilderService` dynamically resolves the matching client origin or falls back to the configured primary default.

`RoutingModule` is decorated with `@Global()` and exports `UrlBuilderService`, making it accessible across all modules.

---

## 2. Supported Routes (`FRONTEND_ROUTES`)

Defined in `src/routing/frontend-routes.config.ts`:

```typescript
export const FRONTEND_ROUTES = {
  RESET_PASSWORD: 'reset-password',
  EMAIL_VERIFICATION: 'verify-email',
  AUTH_CALLBACK: 'auth/callback',
  AUTH_LOGIN: 'auth/login',
} as const;

export type FrontendRoute = (typeof FRONTEND_ROUTES)[keyof typeof FRONTEND_ROUTES];
```

---

## 3. Key Capabilities

### Dynamic Origin & Subpath Resolution
- **In Production**: Automatically resolves the caller's base origin from `options.origin`, the incoming `req` (`origin` or `referer` header), or falls back to `ALLOWED_ORIGINS[0]`. Open redirect attacks are mitigated because unallowed origins are automatically rejected and replaced by the primary default origin.
- **In Development (`DEV_ENTRY_PATHS`)**: Preserves the caller's LAN IP / localhost and dev entry subpaths (e.g. `/_Pages/Website` or `/_Pages/Portal`).
- **Support for Subpath Entry Points (`entryPath`)**: When specified in `UrlBuilderOptions`, prefixes the target route:
  - Example: `entryPath: '/_Pages/Website'`, `route: 'auth/callback'` $\rightarrow$ `${origin}/_Pages/Website/auth/callback`.

### URL Helper Methods

| Method | Description |
| :--- | :--- |
| `getBaseUrl(options?)` | Resolves the validated base origin string. |
| `buildFrontendUrl(route, options?, queryParams?)` | General-purpose builder that safely handles leading/trailing slashes and appends sanitized query params. |
| `getOAuthCallbackUrl(options?, queryParams?)` | Builds the callback URL: `${origin}${entryPath}/auth/callback?status=success`. |
| `getOAuthLoginUrl(options?, queryParams?)` | Builds the login redirect URL: `${origin}${entryPath}/auth/login?error=...`. |
| `getPasswordResetUrl(token, options?)` | Builds `${origin}${entryPath}/reset-password?token=...`. |
| `getEmailVerificationUrl(token, options?)` | Builds `${origin}${entryPath}/verify-email?token=...`. |
| `appendQueryParams(url, params?)` | Clean query string serialization via `URLSearchParams`. |

---

## 4. Usage Example

```typescript
import { Injectable } from '@nestjs/common';
import { UrlBuilderService } from '../routing/url-builder.service.js';

@Injectable()
export class NotificationService {
  constructor(private readonly urlBuilderService: UrlBuilderService) {}

  generateLinks(req: Request, token: string) {
    // 1. Password reset link matching the request origin
    const resetUrl = this.urlBuilderService.getPasswordResetUrl(token, { req });

    // 2. OAuth return callback URL
    const callbackUrl = this.urlBuilderService.getOAuthCallbackUrl(
      { origin: 'http://localhost:4000', entryPath: '/_Pages/Portal' },
      { status: 'success' },
    );

    return { resetUrl, callbackUrl };
  }
}
```
