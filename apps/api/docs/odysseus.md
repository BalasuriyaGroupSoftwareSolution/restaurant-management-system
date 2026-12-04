# Odysseus API: Master Architectural Documentation

Location: `d:\odysseus\api`.
A production-ready NestJS starter template engineered with strict type safety, zero `any` types, multi-origin cookie authentication, Google-grade session management, distributed object storage, and automated local developer tooling.

---

## 1. Core Engineering Principles

1. **Strict Type Safety**: Every entity, DTO, interface, and service method is strictly typed without `any`.
2. **Multi-Origin Cookie Architecture**: Designed to serve multiple frontends (e.g. Website, Portal, Admin) from a single backend without cookie collisions or cross-origin session leaks.
3. **Defense in Depth**: Password lockout limits, constant-time hash comparisons, HMAC-token hashing, CSRF state validation, Cloudflare Turnstile bot protection, and sanitized error boundaries.
4. **Zero-Friction Local Development**: Automated dev startup scripts (`infra/scripts/dev-start.js`) detect active local network interfaces (LAN IP) and configure `.env` dynamically so mobile devices and desktop browsers can test concurrently without manual config edits.

---

## 2. Architecture & Module Map

```
api/
├── docs/                      # Centralized documentation
│   ├── odysseus.md    # Master architecture guide (this file)
│   ├── auth.md                # Comprehensive auth, OAuth, sessions & captcha docs
│   ├── config.md              # Complete typed ENV_KEYS reference
│   ├── routing.md             # Multi-origin URL builder and frontend routing
│   └── storage.md             # S3 / Garage storage & authenticated media delivery
├── infra/                     # Infrastructure and developer tooling
│   ├── docker-compose.yml     # PostgreSQL, Redis, Garage S3
│   └── scripts/dev-start.js   # Dynamic LAN IP detection and .env updater
├── src/
│   ├── auth/                  # Authentication, multi-device sessions, OAuth & CASL
│   ├── captcha/               # Cloudflare Turnstile token verification & guard
│   ├── common/                # Global pipes, filters (NullByte, GlobalException)
│   ├── config/                # Typed configuration via ENV_KEYS and Redis/Winston
│   ├── crypto/                # Bcrypt, HMAC-SHA256, UUID, and Base64URL utilities
│   ├── email/                 # Nodemailer transport, templates, and DNS mail-check
│   ├── event-subscriber/      # TypeORM entity subscriber for signed S3 URLs
│   ├── logger/                # Winston structured logger (AppLogger)
│   ├── media/                 # Secure asset delivery endpoints (/media/:id)
│   ├── routing/               # Dynamic origin resolver & URL builder
│   ├── scheduler/             # BullMQ central repeatable jobs & async worker queue
│   ├── seed/                  # Database seed runners for initial roles and admin
│   ├── storage/               # AWS SDK v3 S3 client, Multer-S3 interceptors
│   ├── user-domain/           # User & Role entities, repositories, DTOs, services
│   ├── app.module.ts          # Root NestJS module
│   └── main.ts                # Application bootstrapper
└── test/                      # Vitest e2e and integration test configuration
```

---

## 3. Implementation Status Matrix

| Module / Feature | Status | Description |
| :--- | :--- | :--- |
| **Multi-Origin Cookie Auth** | ✅ Production Ready | Origin-aware cookie prefixing (`web_`, `portal_`) via `OriginCookieService`. Dev subpaths supported via `DEV_ENTRY_PATHS`. |
| **Session Management (RTR)** | ✅ Production Ready | Multi-device sessions stored in Redis (`auth:session:${userId}:${sid}`). RTR with 30s grace period and reuse detection. |
| **Minimal Login & Profile Flow** | ✅ Production Ready | Vitalis-aligned flow: `POST /auth/login` sets HTTP-only cookies and returns `{ id: user.id }`. Frontend immediately requests `GET /auth/profile`. |
| **Social OAuth** | ✅ Production Ready | Google, Facebook, and GitHub OAuth with single-use Redis state nonce, primary verified email validation, and automatic account linking. |
| **Partial Unique Indices** | ✅ Production Ready | PostgreSQL partial unique indices on `googleId`, `facebookId`, `githubId` preventing social account collision race conditions. |
| **Adaptive Captcha** | ✅ Production Ready | Cloudflare Turnstile integration with `AdaptiveCaptchaGuard` (triggers on 3 consecutive failed logins) and `CaptchaGuard` on forgot-password. |
| **Central BullMQ Scheduler** | ✅ Production Ready | Central `SchedulerModule` managing UTC repeatable cron jobs (`upsertJobScheduler`) and background task execution via `SchedulerProcessor`. |
| **Asynchronous Email Offload** | ✅ Production Ready | Mail delivery pushed to `scheduler-queue` (`send-email-job`) with 3 retry attempts and exponential backoff, freeing request threads. |
| **Scoped Error Handling** | ✅ Production Ready | `OAuthExceptionFilter` intercepts OAuth failures and redirects browser cleanly to frontend login with sanitized error codes. |
| **Crypto Abstraction** | ✅ Production Ready | `CryptoService` encapsulates Bcrypt, HMAC token hashing, timing-safe equality, UUID generation, and Base64URL codec. |
| **Dynamic Routing** | ✅ Production Ready | `UrlBuilderService` generates absolute links for password resets, email verification, OAuth returns, and logins. |
| **Object Storage (Garage S3)**| ✅ Production Ready | Lightweight S3-compatible Garage container with direct Multer-S3 uploads and dual delivery mode (302 redirect vs direct stream). |
| **Authenticated Media & Caching**| ✅ Production Ready | `src/media` serves private assets with `Cache-Control: private, max-age=300`, `ETag`, and conditional `304 Not Modified` handling. |
| **User & Role Domain** | ✅ Production Ready | `UserEntity` with single `profilePicKey`, nullable `passwordHash` (for OAuth), `AuthProvider` enum, and CASL RBAC. |
| **Email Verification** | ✅ Production Ready | Out-of-band email tokens with 24h expiration, single-use activation, and DNS MX domain checking. |
| **Password Management** | ✅ Production Ready | 15m reset tokens with version bumping (`resetTokenVersion`) and global session termination across all devices. |
| **Structured Logging** | ✅ Production Ready | Winston-based `AppLogger` supporting colored console in dev and structured JSON output in production (`STDOUT_IN_JSON`). |
| **Test Suite** | ✅ 100% Passing | 22 test suites with 73 unit tests passing cleanly in Vitest (hermetic DNS mocking, using `@balasuriya-software.com`). |

---

## 4. Key Subsystem Highlights

### 4.1 Authentication & Multi-Origin Cookies
- **Problem Solved**: Modern fullstack apps often have multiple client apps (marketing site, client dashboard, admin portal) accessing one API. Traditional single-cookie auth causes session collisions when logging into multiple apps on the same domain or port.
- **Solution**: `OriginCookieService` dynamically attaches application prefixes (`web_accessToken`, `portal_accessToken`) based on domain in production, or referer subpaths (`/_Pages/Website`, `/_Pages/Portal`) in local development.
- **Vitalis Flow Alignment**: `POST /auth/login` validates credentials, sets HTTP-only cookies, and returns strictly `{ id: user.id }`. The frontend immediately invokes `GET /auth/profile` with `credentials: 'include'` to validate that cookies were accepted by the browser and retrieve full profile state.

### 4.2 Google-Grade Multi-Device Session Security
- Every authentication event (Local or OAuth) mints a dedicated Session ID (`sid`).
- Sessions are audited in Redis with device IP, user-agent, and last active timestamp.
- Users can view and selectively revoke remote devices (`GET /auth/sessions`, `DELETE /auth/sessions/:sid`).
- Refresh Token Rotation (RTR) includes a **30-second grace window** (`auth:grace:${hash}`) to tolerate mobile network retries and multi-tab race conditions without breaking user sessions.
- Automatic session termination triggers on password change or password reset.

### 4.3 Social OAuth & Adaptive Captcha
- **OAuth Initiation**: `GET /auth/:provider` (guarded by `CaptchaGuard`).
- **Cryptographic Replay Protection**: `AuthService.generateOAuthState` stores a random UUID nonce in Redis (`auth:oauth:nonce:${nonce}`) with a 5-minute TTL. On callback, `handleOAuthCallback` verifies and atomically deletes (`DEL`) the nonce, blocking replay attacks.
- **Partial Unique DB Indices**: PostgreSQL partial unique indices (`IDX_USER_GOOGLE_ID`, `IDX_USER_FACEBOOK_ID`, `IDX_USER_GITHUB_ID`) allow multiple `null` rows while guaranteeing uniqueness among non-null provider IDs.
- **Adaptive Captcha**: `POST /auth/login` is protected by `AdaptiveCaptchaGuard`. It monitors consecutive failed login attempts in Redis cache and demands a valid Cloudflare Turnstile token once 3 failed attempts are reached within a 1-minute window. `POST /auth/forgot-password` is protected by `CaptchaGuard`.

### 4.4 Central BullMQ Queue & Email Delivery Offloading
- **Single Central Worker**: All repeatable background cron schedules and job queues run under `SchedulerModule` on the central `scheduler-queue`.
- **Repeatable UTC Jobs**: Registered through `SchedulerService.upsertJobScheduler` (e.g. data cleanup, heartbeat).
- **Asynchronous Mail Dispatch**: `EmailService.send()` offloads outgoing emails to `SEND_EMAIL_JOB`. `SchedulerProcessor` handles SMTP delivery via `EmailService.sendDirect()` with 3 attempts and exponential retry backoff, keeping user-facing HTTP responses instantaneous.

### 4.5 Garage Object Storage & Caching
- **Garage S3 Engine**: Runs locally via Docker on port `7030` (`dxflrs/garage:v2.3.0`).
- **Dual Delivery Modes (`StorageDeliveryMode`)**:
  - `REDIRECT` (GitHub style): Issues an HTTP 302 redirect to a short-lived presigned S3 URL (60s). Offloads media traffic from the API process directly to object storage.
  - `STREAM`: Pipes binary streams through the API for environments where S3 cannot be directly exposed to clients.
- **Client Browser Caching**: Streaming endpoints return AWS S3 `ETag` and `Cache-Control: private, max-age=300`. Requests with matching `If-None-Match` return HTTP `304 Not Modified`, saving server bandwidth.

---

## 5. Operational Considerations & Known Edge Cases

### 5.1 Local Development OAuth Placeholders
- Passport strategies fail initialization if credentials are empty strings. The project includes non-empty placeholders (`dev_google_client_id`, etc.) in `.env` and `example.dev.env` so the NestJS server starts cleanly out of the box without requiring real cloud API credentials.

### 5.2 Garage S3 SigV4 Region Synchronization
- Garage strictly validates AWS Signature Version 4 region strings. `AWS_REGION` in `.env` must strictly match `s3_region` in `garage.toml` (default: `us-east-1`).

### 5.3 Hermetic / Offline Test Suite
- `MailCheckService` performs native DNS MX lookups (`dns.resolveMx`). Unit test suite `mail-check.service.spec.ts` mocks `node:dns/promises` so test runs are completely hermetic and fast in air-gapped CI/CD environments without network timeouts. All test emails strictly use `@balasuriya-software.com`.

---

## 6. Development & Testing Workflow

### Running Locally
```bash
# 1. Start background infrastructure (PostgreSQL, Redis, Garage)
docker compose up -d

# 2. Start API in development mode (auto-syncs LAN IP into .env)
pnpm run start:dev
```

### Running Tests & Verification
```bash
# Run full unit test suite (Vitest)
pnpm test

# Verify production build compilation
pnpm run build
```
