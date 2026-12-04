# Odysseus API

Production-ready NestJS API template featuring multi-origin authentication, Google-grade multi-device sessions with Refresh Token Rotation (RTR), structured logging, and resilient email domain validation.

---

## Documentation

Comprehensive documentation is available in the [`docs/`](./docs/) directory:

- [**Master Architecture Guide**](./docs/odysseus.md): Complete system map, implementation matrix, submodules, and development workflows.
- [**Authentication & Multi-Device Sessions**](./docs/auth.md): Cookie-based multi-origin authentication, Google-grade multi-device sessions, Refresh Token Rotation (RTR), compromise detection, adaptive captcha, and single-use OAuth state nonces.
- [**Configuration Guide**](./docs/config.md): Detailed reference of all environment variables (`ENV_KEYS`), reverse proxy setups, Redis, email, BullMQ, and logging configurations.
- [**Routing Module**](./docs/routing.md): Dynamic multi-origin URL resolution and link generation for emails and password reset flows.
- [**Storage & Media Delivery**](./docs/storage.md): Garage S3 integration, Multer-S3 file uploads, dual delivery modes, and browser ETag caching.

---

## Key Features

- **Multi-Origin & Prefixed Cookies**: Support for multiple frontend clients (website, customer portal, admin console) on the same domain without cookie collisions.
- **Vitalis-Aligned Auth & Cookie Verification**: `POST /auth/login` sets HTTP-only cookies and returns `{ id: user.id }`; client calls `GET /auth/profile` to immediately verify cookie acceptance and retrieve user data.
- **Google-Grade Multi-Device Session Management**:
  - Independent session IDs (`sid`) per device.
  - Refresh Token Rotation (RTR) with automatic reuse/theft detection.
  - 30-second Redis grace window (`auth:grace:${tokenHash}`) preventing false logouts during concurrent browser tab refreshes.
  - Remote session listing and individual/bulk session termination endpoints.
- **Central BullMQ Scheduler & Async Mail Delivery**: Single worker module managing repeatable UTC cron jobs and offloading SMTP email delivery to background queue with retry backoff.
- **Adaptive Bot & Brute Force Defense**: Cloudflare Turnstile integration with `AdaptiveCaptchaGuard` (triggers after 3 failed logins) and `CaptchaGuard` on password reset initiation.
- **DNS Email Domain Validation**: Custom `@IsValidEmailDomain()` decorator backed by `MailCheckService` with 24h caching, pre-seeded domains, and fail-open resilience.
- **PostgreSQL Partial Unique Indices**: Uniqueness guarantees for OAuth provider IDs (`IDX_USER_GOOGLE_ID`, etc.) without collision on null rows.
- **PostgreSQL Null Byte Sanitization**: Global `NullBytePipe` automatically rejects payloads containing `\0` before reaching validation or database layers.
- **Structured Winston Logging**: Correlated request tracing via `AsyncLocalStorage` (`RequestContextMiddleware`) with typed `LogLevel` constants.
- **Client Caching on Streaming Media**: Private media streams emit `ETag`, `Cache-Control: private, max-age=300`, and handle `304 Not Modified`.
- **Generic Pagination Contract**: Standardized `PaginatedResponse<T>` interface for all collection endpoints.

---

## Getting Started

### 1. Prerequisites
- Node.js >= 20.x
- Docker & Docker Compose (for local PostgreSQL and Redis)
- pnpm or npm

### 2. Environment Setup
Copy the development environment template:
```bash
cp example.dev.env .env
```

### 3. Start Infrastructure (Docker)
```bash
docker compose up -d
```

### 4. Install Dependencies & Run API
```bash
pnpm install
pnpm run start:dev
```

### 5. Running Tests
```bash
pnpm run test
```
