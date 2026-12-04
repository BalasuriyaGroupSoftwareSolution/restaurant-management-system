# Auth & Security Module

Location: `src/auth` and `src/captcha`.
A production-grade, cookie-first authentication and authorization subsystem designed for multi-origin architectures (e.g. public website, client portal, internal admin) sharing a unified NestJS backend.

---

## 1. High-Level Architecture

```mermaid
sequenceDiagram
    autonumber
    actor User as Browser / Frontend
    participant API as NestJS API (/auth)
    participant Provider as OAuth Provider (Google/FB/GitHub)
    participant Turnstile as Cloudflare Turnstile
    participant Redis as Redis Cache & Session Store

    alt Local Login (Email + Password)
        User->>API: POST /auth/login { userEmail, password, captchaToken? }
        opt Failed Attempts >= 3
            API->>Turnstile: AdaptiveCaptchaGuard verifies captchaToken
            Turnstile-->>API: Valid / Invalid
        end
        API->>API: Verify password (bcrypt constant-time)
        API->>Redis: Create Device Session (auth:session:${userId}:${sid})
        API->>API: OriginCookieService sets prefixed HTTP-only cookies (web_ or portal_)
        API-->>User: 200 OK + Set-Cookie (accessToken, refreshToken) + { id: user.id }
        User->>API: GET /auth/profile (credentials: 'include')
        API-->>User: 200 OK + { user: { id, email, firstName, ... } }
    else Social OAuth (Google / Facebook / GitHub)
        User->>API: GET /auth/:provider?origin=...&entryPath=...
        opt Turnstile Captcha Enabled
            API->>Turnstile: Verify captchaToken (siteverify)
            Turnstile-->>API: Valid / Invalid
        end
        API->>Redis: Store state nonce with 5m TTL (auth:oauth:nonce:${nonce})
        API->>API: Generate Base64URL state (nonce + origin + entryPath)
        API-->>User: 302 Redirect to Provider Auth URL
        User->>Provider: Authenticates & Consents
        Provider-->>User: 302 Redirect to /auth/:provider/callback?code=...&state=...
        User->>API: GET /auth/:provider/callback?code=...&state=...
        API->>Redis: Atomically verify and delete nonce (DEL) to prevent replay
        API->>Provider: Exchange authorization code for Profile & Tokens
        API->>API: findOrCreateOAuthUser (verify primary email & link IDs)
        API->>Redis: Create Device Session
        API->>API: OriginCookieService sets prefixed HTTP-only cookies
        API-->>User: 302 Redirect to ${targetOrigin}${entryPath}/auth/callback?status=success
        User->>API: GET /auth/profile (credentials: 'include')
        API-->>User: 200 OK + { user: { id, email, firstName, ... } }
    end
```

---

## 2. Directory Structure

| Path | Purpose |
| :--- | :--- |
| `auth.module.ts` | Global authentication module. Configures JWT, Passport, Redis cache, throttler, CASL, and OAuth strategies. Exports `AuthService`, `OriginCookieService`, cookie guards, `JwtModule`, and `CaslModule`. |
| `auth.controller.ts` | Endpoints under `/auth` for local authentication, device session management, password recovery, email verification, and social OAuth. |
| `auth.service.ts` | Core authentication business logic: token generation, session rotation (RTR + grace period), password lockout, account linking, and OAuth handling. |
| `origin-cookie.service.ts` | Origin validation, multi-tenant cookie prefix resolution (`web_`, `portal_`), secure cookie serialization and clearing. |
| `guards/` | Admission control guards: `JwtCookieAuthGuard`, `OptionalJwtCookieAuthGuard`, `JwtRefreshGuard`, `LocalAuthGuard`, `AdaptiveCaptchaGuard`, `CaptchaGuard`, `JwtAuthGuard` (Bearer), `GoogleAuthGuard`, `FacebookAuthGuard`, `GitHubAuthGuard`. |
| `strategies/` | Passport strategies: `local`, `jwt` (Bearer header), `jwt-refresh` (cookie), `google`, `facebook`, `github`. |
| `filters/` | `OAuthExceptionFilter`: Scoped exception filter for OAuth callbacks; maps failures to safe error codes and redirects the browser back to the frontend login page. |
| `casl/` | Fine-grained RBAC/ABAC authorization: `CaslAbilityFactory`, `PoliciesGuard`, `@CheckPolicies()`, `Action` enum. |
| `decorators/` | `@Public()`, `@CurrentUser()`. |
| `dto/` | `LoginDto`, `ChangePasswordDto`, `ResetPasswordDto`, `VerifyEmailDto`. |
| `enums/` | `token-type.enum.ts` (`Access`, `Refresh`, `EmailVerification`, `PasswordReset`), `auth-provider.enum.ts` (`Local`, `Google`, `Facebook`, `GitHub`). |
| `interfaces/` | `TokenPayload`, `OAuthStatePayload`, `DeviceSession`, `SessionResponseDto`, `CachedGraceToken`, profile interfaces. |
| `src/captcha/` | Cloudflare Turnstile verification: `CaptchaService`, `CaptchaGuard`, `CaptchaModule`. |

---

## 3. Configuration Reference

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `ALLOWED_ORIGINS` | **Yes** | — | Comma-separated frontend origins (`scheme://host:port`, no path). |
| `AUTH_COOKIE_PREFIXES` | No | `''` | Comma-separated cookie prefixes, matched 1:1 with frontend applications in order. |
| `DEV_ENTRY_PATHS` | No | `''` | Comma-separated relative frontend subpaths for local development multi-page routing (e.g. `/_Pages/Website,/_Pages/Portal`). Ignored in production. |
| `JWT_ACCESS_SECRET` | **Yes** | — | Signing secret for Access JWTs (HS256). |
| `JWT_REFRESH_SECRET` | **Yes** | — | Signing secret for Refresh JWTs (HS256). |
| `JWT_EMAIL_VERIFICATION_SECRET`| **Yes** | — | Signing secret for Email Verification tokens. |
| `JWT_PASSWORD_RESET_SECRET` | **Yes** | — | Signing secret for Password Reset tokens. |
| `ACCESS_JWT_EXPIRES_IN` | No | `15m` | Lifetime of access tokens and `maxAge` of the access cookie. |
| `REFRESH_JWT_EXPIRES_IN` | No | `7d` | Lifetime of refresh tokens and `maxAge` of the refresh cookie. |
| `PASSWORD_RESET_TOKEN_EXPIRES_IN`| No | `15m` | Lifetime of password reset tokens. |
| `EMAIL_VERIFICATION_TOKEN_EXPIRES_IN`| No | `24h` | Lifetime of email verification tokens. |
| `SHA_SECRET` | **Yes** | — | HMAC secret used to hash refresh tokens before storing in Redis/Database. |
| `OAUTH_CALLBACK_BASE_URL` | No | `http://localhost:4010` | Public base URL used for OAuth callbacks. In production, points to `API_URL`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | — | Google Cloud OAuth 2.0 Web Client credentials. |
| `FACEBOOK_CLIENT_ID` / `FACEBOOK_CLIENT_SECRET` | No | — | Facebook App ID and App Secret. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | No | — | GitHub OAuth Application Client ID and Secret. |
| `CAPTCHA_ENABLED` | No | `false` | When `false`, Turnstile validation is automatically bypassed for local development. |
| `CAPTCHA_SITE_KEY` | No | — | Cloudflare Turnstile public sitekey. |
| `CAPTCHA_SECRET_KEY` | No | — | Cloudflare Turnstile server-side secret key. |

---

## 4. Multi-Origin & Cookie Prefix Pairing

The template enables multiple applications (e.g. public website, authenticated customer portal, back-office admin) to authenticate against the same backend domain without session collision:

### Production Mode (`NODE_ENV=production`)
- `ALLOWED_ORIGINS` maps 1:1 with `AUTH_COOKIE_PREFIXES`:
  ```env
  ALLOWED_ORIGINS=https://website.example.com,https://portal.example.com
  AUTH_COOKIE_PREFIXES=web_,portal_
  ```
  - Requests from `https://website.example.com` receive `web_accessToken` and `web_refreshToken`.
  - Requests from `https://portal.example.com` receive `portal_accessToken` and `portal_refreshToken`.
  - `DEV_ENTRY_PATHS` is completely ignored in production.

### Development Mode (`NODE_ENV=development`)
- Frontends running on the same Vite dev server (`http://localhost:4000` or local network IP `http://192.168.1.8:4000`) use `DEV_ENTRY_PATHS`:
  ```env
  ALLOWED_ORIGINS=http://localhost:4000,http://127.0.0.1:4000,http://192.168.1.8:4000
  AUTH_COOKIE_PREFIXES=web_,portal_
  DEV_ENTRY_PATHS=/_Pages/Website,/_Pages/Portal
  ```
  - The server inspects `req.headers.referer` path:
    - Path starting with `/_Pages/Website` $\rightarrow$ prefixed with `web_`.
    - Path starting with `/_Pages/Portal` $\rightarrow$ prefixed with `portal_`.
  - This allows developers to log into Website and Portal concurrently in the same browser window without session overwrites.
- `infra/scripts/dev-start.js` automatically rewrites `ALLOWED_ORIGINS` in `.env` on startup to bind the current machine's active LAN IP.

---

## 5. Session Management & Refresh Token Rotation (RTR)

### Multi-Device Session Architecture
- Each login (local or OAuth) issues an independent UUID Session ID (`sid`).
- Sessions are stored in Redis under `auth:session:${userId}:${sid}` with device metadata (`ip`, `userAgent`, `lastActive`, `createdAt`).

### 30-Second Grace Window & Reuse Detection
1. **Normal Rotation**: Every call to `POST /auth/refresh` issues a new access token and a new refresh token with an updated token hash.
2. **Grace Window (`auth:grace:${oldTokenHash}`)**:
   - The old refresh token hash is retained in Redis for 30 seconds.
   - If a concurrent tab or flaky mobile connection replays the old token within 30 seconds, the API returns the freshly issued token pair rather than failing.
3. **Compromise / Reuse Detection**:
   - If an expired or rotated refresh token is presented **after** the 30-second window, the system flags the session as compromised and revokes the device session immediately.

### Remote Session Control
- Users can view all active logged-in devices (`GET /auth/sessions`).
- Users can terminate an individual session (`DELETE /auth/sessions/:sid`).
- Users can log out all other devices while preserving their current session (`DELETE /auth/sessions`).
- Any password reset or password change automatically terminates **all** active device sessions globally.

---

## 6. Social OAuth (Google, Facebook, GitHub)

### Security Features
1. **CSRF & Replay Protection via Short-Lived Redis Nonce**:
   The initiation guards (`GoogleAuthGuard`, `FacebookAuthGuard`, `GitHubAuthGuard`) generate a random UUID nonce stored in Redis with a 5-minute TTL under `auth:oauth:nonce:${nonce}`. It is encoded along with the origin and dev entry path into a Base64URL state payload:
   ```json
   {
     "nonce": "c6206121-7584-4890-aeb9-3b6ef9386377",
     "origin": "http://localhost:4000",
     "entryPath": "/_Pages/Website"
   }
   ```
   On callback, `handleOAuthCallback` verifies and atomically deletes (`DEL`) the nonce from Redis. Any reused, expired, or tampered nonce is immediately rejected.
2. **Multi-Origin Callback Redirection**:
   On completion, `AuthService.handleOAuthCallback` resolves the origin and dev entry path from `state`, sets the appropriate cookies (`web_` vs `portal_`), and redirects to:
   `${origin}${entryPath}/auth/callback?status=success`
3. **Graceful Error Handling (`OAuthExceptionFilter`)**:
   If a user cancels OAuth or an authentication error occurs, `OAuthExceptionFilter` intercepts the failure, logs the detailed error on the server via `AppLogger`, and redirects the user safely back to:
   `${origin}${entryPath}/auth/login?error=access_denied` (or `oauth_failed`)
   Internal database or stack trace details are never leaked in the query parameters.
4. **Strict Primary Verified Email Checks**:
   - Google Strategy: Requires `profile.emails[0].verified === true`.
   - GitHub Strategy: Fetches user emails via GitHub API and requires `primary: true` and `verified: true`.
   - Facebook Strategy: Requires a valid verified email address.
5. **Partial Unique PostgreSQL Indices & Account Linking**:
   - In `UserEntity`, partial unique indices ensure no two accounts share the same third-party ID while permitting multiple `null` values:
     - `@Index('IDX_USER_GOOGLE_ID', { unique: true, where: '"googleId" IS NOT NULL' })`
     - `@Index('IDX_USER_FACEBOOK_ID', { unique: true, where: '"facebookId" IS NOT NULL' })`
     - `@Index('IDX_USER_GITHUB_ID', { unique: true, where: '"githubId" IS NOT NULL' })`
   - Accounts are automatically linked if the verified email matches an existing account.
   - `AuthProvider` enum (`Local`, `Google`, `Facebook`, `GitHub`) and `OAuthProvider = Exclude<AuthProvider, AuthProvider.Local>`.
   - `UserEntity.passwordHash` is `nullable: true` for pure OAuth accounts.

---

## 7. Cloudflare Turnstile Captcha

Location: `src/captcha`.

- **Verification**: `CaptchaService` sends a native `fetch` request to Cloudflare Turnstile siteverify:
  `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`
- **Guards**:
  - `CaptchaGuard`: Extracts the token from `req.body.captchaToken`, `req.query.captchaToken`, or header `x-captcha-token`. Applied unconditionally to `POST /auth/forgot-password` and OAuth initiation routes.
  - `AdaptiveCaptchaGuard`: Monitors consecutive failed login attempts in Redis cache (`auth:failed-attempts:${key}`). Captcha is only required once 3 failed attempts are reached within a 1-minute window, balancing security against brute force with minimal friction for valid users.
- **Zero-Friction Dev Mode**: Setting `CAPTCHA_ENABLED=false` automatically bypasses verification, allowing frontend development without valid Cloudflare credentials.
- **DTO Support**: `LoginDto` and `ForgotPasswordDto` include optional `captchaToken?: string`.

---

## 8. HTTP Endpoints Summary

| Method | Route | Guards | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | `ThrottlerGuard`, `AdaptiveCaptchaGuard`, `LocalAuthGuard` | Email/password login. Issues cookies, creates Redis session, and returns `{ id: user.id }`. |
| `POST` | `/auth/refresh` | `JwtRefreshGuard` | Rotates tokens (RTR with 30s grace window). Returns `{ user: { id } }`. |
| `POST` | `/auth/logout` | Public | Revokes current device session in Redis and clears cookies. |
| `GET` | `/auth/profile` | `JwtCookieAuthGuard` | Retrieves current authenticated user profile (`{ user: { ... } }`). |
| `GET` | `/auth/sessions` | `JwtCookieAuthGuard` | Lists all active device sessions for the current user. |
| `DELETE` | `/auth/sessions/:sid`| `JwtCookieAuthGuard` | Terminates a specific remote session by Session ID. |
| `DELETE` | `/auth/sessions` | `JwtCookieAuthGuard` | Revokes all sessions except the current caller. |
| `POST` | `/auth/forgot-password`| `ThrottlerGuard`, `CaptchaGuard` | Generates a 15m password reset token and enqueues email job via `EmailService`. Always returns generic 200 OK. |
| `POST` | `/auth/reset-password` | `ThrottlerGuard` | Resets password, invalidates previous passwords, bumps `resetTokenVersion`, and terminates all sessions. |
| `POST` | `/auth/change-password`| `JwtCookieAuthGuard` | Validates old password, applies new password, and revokes all sessions globally. |
| `POST` | `/auth/verify-email` | Public | Verifies email token and activates `Pending` account to `Active`. |
| `POST` | `/auth/resend-verification`| Public | Issues a new 24h email verification link. |
| `GET` | `/auth/google` | `CaptchaGuard`, `GoogleAuthGuard` | Initiates Google OAuth consent. |
| `GET` | `/auth/google/callback` | `GoogleAuthGuard`, `OAuthExceptionFilter` | Handles Google OAuth callback and sets cookies. |
| `GET` | `/auth/facebook` | `CaptchaGuard`, `FacebookAuthGuard` | Initiates Facebook OAuth consent. |
| `GET` | `/auth/facebook/callback` | `FacebookAuthGuard`, `OAuthExceptionFilter` | Handles Facebook OAuth callback and sets cookies. |
| `GET` | `/auth/github` | `CaptchaGuard`, `GitHubAuthGuard` | Initiates GitHub OAuth consent. |
| `GET` | `/auth/github/callback` | `GitHubAuthGuard`, `OAuthExceptionFilter` | Handles GitHub OAuth callback and sets cookies. |

---

## 9. Typical Frontend Integration Flow

1. **Login Flow (Vitalis Parity)**:
   - Client sends credentials to `POST /auth/login`.
   - The server validates credentials, sets HTTP-only cookies (`access_token`, `refresh_token`), and responds with strictly `{ id: user.id }`.
   - The frontend immediately calls `GET /auth/profile` with `credentials: 'include'`:
     - Confirms that the browser accepted and transmitted the HTTP-only cookies.
     - Retrieves full user details (name, email, avatar URL, roles, permissions).

2. **Authentication State Verification & Token Refresh**:
   - Frontend boots up and calls `GET /auth/profile` with `credentials: 'include'`.
   - If HTTP `200`: User is authenticated.
   - If HTTP `403`: Access token is expired. `APIMethods.errorHandler` intercepts 403, calls `refreshAuth()` (sharing a single `refreshPromise` across concurrent calls), and transparently retries the original request once refreshed.
   - If HTTP `401`: Both tokens missing; clears auth state quietly if unauthenticated, or logs out if previously authenticated.

3. **Social Login Redirection**:
   - Link button to `http://localhost:4010/auth/google?origin=http://localhost:4000&entryPath=/_Pages/Website`.
   - On completion, browser lands on `${origin}${entryPath}/auth/callback?status=success`.
   - Frontend calls `GET /auth/profile` to populate global user state.
