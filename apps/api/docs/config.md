# Configuration Guide

Location: `src/config/`. Centralized application configuration managed through NestJS `ConfigModule` and strictly mapped to typed keys via `src/config/env.keys.ts`.

---

## 1. Configuration Architecture

All environment access throughout the codebase uses the typed constant enum `ENV_KEYS` rather than magic strings:

```typescript
import { ConfigService } from '@nestjs/config';
import { ENV_KEYS } from './config/env.keys.js';

const port = configService.get<number>(ENV_KEYS.PORT, 3000);
```

Default values and development fallbacks are maintained in `example.dev.env`.

---

## 2. Environment Variables Reference

| Variable | Required | Default | Type | Description |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | No | `development` | String | Environment mode: `development`, `production`, `test`. Controls cookie security, CORS, and logging formats. |
| `PORT` | No | `3000` | Number | Port on which the HTTP server listens. |
| `API_URL` | No | `http://localhost:4010` | URL | Public base URL of the API. |
| `PRODUCT_NAME` | No | `DineFlow` | String | Application display name (used in email subjects and logging metadata). |
| `TRUST_PROXY` | No | `false` | Boolean / Number | Reverse proxy trust level. `false` (direct), `true`, `1` (single hop, e.g. AWS ALB/Nginx), or `2` (Cloudflare + ALB). |
| `ALLOWED_ORIGINS` | **Yes** | — | Comma-separated URLs | Whitelisted frontend origins (e.g. `http://localhost:4000,https://app.example.com`). No trailing paths. |
| `AUTH_COOKIE_PREFIXES` | No | `''` | Comma-separated strings | Cookie prefixes paired 1:1 with frontend applications (e.g. `web_,portal_`). |
| `DEV_ENTRY_PATHS` | No | `''` | Comma-separated paths | Relative application subpaths for local development multi-page routing (e.g. `/_Pages/Website,/_Pages/Portal`). Ignored in production. |
| `JWT_ACCESS_SECRET` | **Yes** | — | String | Secret key for signing and verifying Access JWTs (HS256). |
| `JWT_REFRESH_SECRET` | **Yes** | — | String | Secret key for signing and verifying Refresh JWTs (HS256). |
| `JWT_EMAIL_VERIFICATION_SECRET` | **Yes** | — | String | Secret key for signing and verifying Email Verification JWTs. |
| `JWT_PASSWORD_RESET_SECRET` | **Yes** | — | String | Secret key for signing and verifying Password Reset JWTs. |
| `ACCESS_JWT_EXPIRES_IN` | No | `15m` | Duration | Access token lifetime and cookie `maxAge` (e.g. `15m`, `1h`). |
| `REFRESH_JWT_EXPIRES_IN` | No | `7d` | Duration | Refresh token lifetime and cookie `maxAge` (e.g. `7d`, `30d`). |
| `PASSWORD_RESET_TOKEN_EXPIRES_IN` | No | `15m` | Duration | Lifetime of password reset tokens. |
| `EMAIL_VERIFICATION_TOKEN_EXPIRES_IN` | No | `24h` | Duration | Lifetime of email verification tokens. |
| `SHA_SECRET` | **Yes** | — | String (32+ bytes) | HMAC secret key used to hash refresh tokens before storing in Redis. |
| `REDIS_HOST` | No | — | String | Redis server hostname. If omitted or in test mode, in-memory caching is used. |
| `REDIS_PORT` | No | `6379` | Number | Redis server port. |
| `REDIS_PASSWORD` | No | — | String | Redis authentication password. |
| `LOG_LEVEL` | No | `info` | Enum (`LogLevel`) | Minimum logging level: `fatal`, `error`, `warn`, `info`, `http`, `verbose`, `debug`. |
| `LOG_TO_FILE` | No | `false` | Boolean | Whether to write logs to disk with daily rotation. |
| `LOG_RETENTION` | No | `14d` | String | Log file retention period (e.g. `14d`, `30d`). |
| `LOG_MAX_SIZE` | No | `50m` | String | Maximum size per log file before rotation. |
| `STDOUT_IN_JSON` | No | `false` | Boolean | If `true`, formats stdout logs as JSON (recommended for containerized / CloudWatch / Datadog logging). |
| `EMAIL_HOST` | No | — | String | SMTP server hostname. |
| `EMAIL_PORT` | No | `587` | Number | SMTP server port. |
| `EMAIL_USER` | No | — | String | SMTP username. |
| `EMAIL_PASSWORD` | No | — | String | SMTP password. |
| `EMAIL_FROM` | No | `no-reply@localhost` | Email | Default sender email address. |
| `DB_HOST` | No | `localhost` | String | PostgreSQL database hostname. |
| `DB_PORT` | No | `5432` | Number | PostgreSQL database port. |
| `DB_USERNAME` | No | `postgres` | String | PostgreSQL database username. |
| `DB_PASSWORD` | No | — | String | PostgreSQL database password. |
| `DB_NAME` | No | `dineflow_db` | String | PostgreSQL database name. |
| `DB_SSL` | No | `false` | Boolean | Whether to require SSL for database connection. |
| `DB_TIMEZONE` | No | `UTC` | String | Database connection timezone (default `UTC`). |
| `DB_SKIP_MIGRATIONS` | No | `false` | Boolean | If `true`, skips automatic database migrations on startup. |
| `AWS_ACCESS_KEY` | No | `dineflow_garage_key` | String | S3 / Garage access key ID. |
| `AWS_SECRET_KEY` | No | `dineflow_garage_secret_min16chars` | String | S3 / Garage secret access key (min 16 chars for Garage). |
| `AWS_REGION` | No | `us-east-1` | String | S3 SigV4 region (must match `garage.toml`). |
| `AWS_BUCKET_NAME` | No | `dineflow-bucket` | String | S3 bucket name for storage. |
| `AWS_ENDPOINT` | No | `http://localhost:7030` | URL | S3 / Garage endpoint URL. |
| `AWS_FORCE_PATH_STYLE` | No | `true` | Boolean | Enables path-style URL addressing (`/bucket/key`). |
| `STORAGE_DELIVERY_MODE` | No | `redirect` | String | Media delivery mode: `redirect` (302 Presigned URL) or `stream` (proxied stream). |
| `OAUTH_CALLBACK_BASE_URL` | No | `http://localhost:4010` | URL | Base URL registered with OAuth providers for callback redirects. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | — | String | Google OAuth 2.0 Web Client credentials. |
| `FACEBOOK_CLIENT_ID` / `FACEBOOK_CLIENT_SECRET` | No | — | String | Facebook App ID and App Secret. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | No | — | String | GitHub OAuth Application Client ID and Secret. |
| `CAPTCHA_ENABLED` | No | `false` | Boolean | Enables Cloudflare Turnstile token verification. Set `false` for dev bypass. |
| `CAPTCHA_SITE_KEY` | No | — | String | Cloudflare Turnstile public site key. |
| `CAPTCHA_SECRET_KEY` | No | — | String | Cloudflare Turnstile private secret key. |

---

## 3. Subsystem Architecture

### 1. Reverse Proxy & IP Resolution (`TRUST_PROXY`)
Controls Express `trust proxy` setting via `src/config/proxy.config.ts`:
- `false`: Direct connections (local development).
- `1`: Single reverse proxy hop (AWS ALB, Nginx, or Docker ingress). Resolves client IP from the first untrusted upstream `X-Forwarded-For` entry.
- `2`: Two hops (e.g., Cloudflare CDN in front of an AWS ALB).

### 2. Multi-Origin & Cookie Prefixes (`ALLOWED_ORIGINS`, `AUTH_COOKIE_PREFIXES`, `DEV_ENTRY_PATHS`)
Allows multiple distinct frontends (e.g. public website, portal, admin console) to authenticate against the same API without cookie collisions:

- **In Production**:
  - `ALLOWED_ORIGINS` defines the whitelisted frontend domains.
  - `AUTH_COOKIE_PREFIXES` assigns a distinct prefix to each origin in 1:1 index order.
  - Example:
    ```env
    ALLOWED_ORIGINS=https://website.example.com,https://portal.example.com
    AUTH_COOKIE_PREFIXES=web_,portal_
    ```
    Requests from `https://website.example.com` receive `web_accessToken`.
    Requests from `https://portal.example.com` receive `portal_accessToken`.

- **In Development (`DEV_ENTRY_PATHS`)**:
  - When all frontends run on Vite on the same port (e.g. `http://localhost:4000`), `DEV_ENTRY_PATHS` maps the relative subpaths to cookie prefixes:
    ```env
    ALLOWED_ORIGINS=http://localhost:4000,http://127.0.0.1:4000,http://192.168.1.8:4000
    AUTH_COOKIE_PREFIXES=web_,portal_
    DEV_ENTRY_PATHS=/_Pages/Website,/_Pages/Portal
    ```
  - `dev-start.js` automatically syncs the machine's LAN IP into `ALLOWED_ORIGINS`.

### 3. Redis & BullMQ Configuration (`src/config/redis.config.ts`)
- **KeyvRedis Cache**: Backs device sessions, rate-limit counters, and grace-period tokens.
- **BullMQ Queue Connection**: Backs the central `scheduler-queue` via `createBullmqConnection`, configured with `maxRetriesPerRequest: null` and reconnect retry backoff.
- **Throttler Storage**: Integrates with `@nest-lab/throttler-storage-redis` via `ioredis` with auto-reconnection and exponential backoff.
- In `NODE_ENV=test` or when `REDIS_HOST` is not supplied, falls back to in-memory TTL stores for zero-dependency local testing.

### 4. Logging & Winston (`src/config/winston.config.ts`)
- Configured using `LogLevel` constants (`src/config/log-level.type.ts`).
- When `STDOUT_IN_JSON=true`, logs are emitted as structured JSON objects for ingestion by log collectors.
- When `STDOUT_IN_JSON=false`, emits colored, human-readable NestJS console logs.
- Daily file rotation writes to `logs/combined-%DATE%.log` and `logs/error-%DATE%.log` when `LOG_TO_FILE=true`.

---

## 4. Production Recommendations

1. **Secrets**: Never commit production secrets. Pass `JWT_*_SECRET`, `SHA_SECRET`, and OAuth client secrets via secrets managers (AWS Secrets Manager, Vault, or Kubernetes Secrets).
2. **SameSite & Secure Cookies**: In `production`, cookies automatically enforce `Secure=true` and `SameSite=None` to support cross-site authenticated API calls over HTTPS.
3. **Structured Logging**: Set `STDOUT_IN_JSON=true` and `LOG_LEVEL=info` in production containers.
4. **Proxy Trust**: Always configure `TRUST_PROXY=1` (or your exact proxy hop count) so rate limiting and session auditing record actual client IPs instead of the load balancer's internal IP.
