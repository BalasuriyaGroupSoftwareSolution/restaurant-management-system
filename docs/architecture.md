# DineFlow architecture

How DineFlow is built: structure, data, flows, security and deployment. The diagrams can be edited in draw.io (`diagrams/drawio`). API details: [`apps/api/docs`](../apps/api/docs/).

## Architecture overview

### Context

![System context](diagrams/png/01-system-context.png)

### Containers

![Containers](diagrams/png/02-system-architecture.png)

| Container | Technology | Responsibility |
| --- | --- | --- |
| DineFlow POS (Windows) | Electron 45, React 19, Tailwind 4, better-sqlite3 with SQLCipher | Selling offline; local source of truth; outbox; printing; branch hub |
| DineFlow POS (tablet) | The same till code from apps/pos in a browser worker, SQLite (WebAssembly) in the browser's private files | `apps/web/till`; served at `/till/`; `till-plugin.ts` swaps only the Windows parts |
| DineFlow Till for Android | Small Java app with a WebView | `apps/till-android`; opens `/till/` and gives it printers, cash drawer, shop Wi-Fi screens and a second screen |
| Back office and public pages | React 19, Vite 8, React Router, SCSS; service worker for kiosk and waiter outbox | Owners and staff manage the restaurant; guests order, book and give feedback |
| Cloud API | NestJS 12, TypeORM 1.1, Node 22, BullMQ 6 | Business rules, sync, tax documents, reports, scheduled jobs |
| Database | PostgreSQL 17 (125 tables, 55 migrations) | System of record for all tenants |
| Queue and cache | Redis 7 | BullMQ jobs, rate limits, short-lived cache |
| Object storage | S3-compatible (Garage in development, Cloudflare R2 in production) | Photos, media, backups, tax document archive |
| Shared packages | TypeScript 6 packages | shared-types, validation, tax-core, tax-country-lk, promotion-core, loyalty-core, voucher-core |

### Key design decisions

| # | Decision | Why | Consequence |
| --- | --- | --- | --- |
| AD-1 | The till's encrypted SQLite database is the source of truth for its own sales. | Service must not stop when the internet does. | Cloud receives sales later; conflicts resolved by version. |
| AD-2 | Transactional outbox with UUIDv7 idempotency keys; cloud answers APPLIED, DUPLICATE, STALE or REJECTED. | Exactly-once effect over unreliable networks. | A row is SYNCED only after an answer; retries are safe. |
| AD-3 | The till prints receipts only; tax documents are issued centrally by the cloud with one YYMMM_QQQQ_XXXXX sequence per branch. | IRD rules; s.20(1) allows 28 days; offline tax invoices not confirmed by IRD. | Customers asking for a tax invoice get it from the cloud after sync. |
| AD-4 | Tax rules in a country pack (tax-country-lk) used by a generic engine (tax-core). | Other countries later; rules change by gazette. | Golden cases run on till and cloud. |
| AD-5 | Engines (tax, promotion, loyalty, voucher) are pure TypeScript packages shared by till and cloud. | Same answer offline and online. | Engines must not use I/O. |
| AD-6 | TypeORM migrations, never synchronize; migrations run at start-up with a lock. | Safe upgrades of live data. | Every entity change needs a migration in migrations/index.ts. |
| AD-7 | Feature keys with plan mapping and add-ons (entitlements); tills receive features at check-in. | Sell modules per plan; gate offline too. | New modules add keys; keys are never renamed. |
| AD-8 | Non-payment never stops tills or deletes data; only uploads are refused while suspended. | Business rule from the owner. | Suspended tenants keep selling; data waits. |
| AD-9 | One branch-hub till per branch serves kitchen screens on the shop Wi-Fi; the cloud relays as a fallback. | Kitchen keeps working without internet. | Hub selection and port 7420 configured per branch. |
| AD-10 | Kept the original NestJS + Vite template instead of Next.js + Prisma. | Approved by the owner on 4 Dec 2026; less rework. | Web is a Vite SPA; API uses TypeORM. |
| AD-11 | One till code base for Windows, browser and Android. | A fix reaches every kind of till; same receipts and totals. | Windows-only parts sit behind small modules that `till-plugin.ts` replaces. |
| AD-12 | Whole service on one server with Docker Compose; database and files are managed services. | Lowest cost and simplest to run at launch. | To grow: a bigger server first, then a second API server. |

## Components

### Till (DineFlow POS)

![Till components](diagrams/png/04-pos-components.png)

- **Renderer** (React) shows screens and talks to the main process only through a typed IPC contract (shared/ipc-contract.ts). It has no Node access (context isolation, sandbox, CSP).
- **Main process** holds the services: PIN sign-in and lockout, orders, payments, shifts, kitchen, vouchers, attendance, printing, the outbox pusher, menu/customer/promotion/voucher sync, the hub server and the POS updater.
- **Database** (db/database.ts, db/migrations.ts): SQLCipher with a key protected by Windows DPAPI, synchronous = FULL, local backups.
- **POS updater**: checks the cloud on every check-in, downloads the installer, checks SHA-512 and the publisher, installs when the till is free (no open order, idle 15 minutes, shift closed or 2–5 am); a manager can install now or postpone up to 3 days.

### Cloud API

![API modules](diagrams/png/05-api-modules.png)

The API has 52 controllers and about 480 routes. Modules follow NestJS conventions: controller (HTTP), service (rules), entities (TypeORM), DTOs (class-validator, shared rules from packages/validation). Cross-cutting parts: tenant context guard, CASL abilities, role permissions, rate limiting, audit, Winston logging, health check, scheduler (BullMQ), email queue, storage.

| Scheduled job | When (Asia/Colombo) | What it does |
| --- | --- | --- |
| Subscription status | Daily 00:30 | TRIAL/ACTIVE → PAST_DUE → SUSPENDED after grace; reminder emails |
| Database backup | Daily 01:00 | pg_dump gz + SHA-256, tax document archive to S3, prune after 30 days |
| RAMIS filing | Every minute | Send pending tax documents (stub); retry 1, 2, 4 … 60 min; recheck every 6 h when not connected |
| Invoice request retry | Every 5 minutes | Issue waiting requests whose orders have arrived |
| Campaign sending | Every 10 minutes | Scheduled marketing emails |
| Meal plan renewals | Hourly | Renew prepaid meal plans |
| Birthday and win-back emails | Daily from 09:00 | Automations for customers who agreed |

### Web

Two Vite builds: the portal (`build-portal`: back office plus the website till, served at `app.<domain>`) and the public website (`build-website`, served at `<domain>`). The back office uses a shared UI kit (PageHeader, Panel, Drawer, Tabs, Badge…), a grouped sidebar and a restaurant/branch switcher. Public routes: /order/:slug/:branch, /order-track, /kiosk, /waiter, /book/:slug/:branch, /kitchen-screen, feedback and unsubscribe. Kiosk and waiter pages keep an outbox in the browser so they work offline.

## Data design

### Cloud database

PostgreSQL 17 with 125 tables created by 55 TypeORM migrations. Every tenant-owned table has tenantId; most branch data also has branchId. Primary keys are text ids (UUIDv7 from tills). Money is stored as integer cents. The four diagrams below cover the main tables.

![Core tables](diagrams/png/06-er-core.png)

![Customer tables](diagrams/png/07-er-customers-vouchers.png)

![Operations tables](diagrams/png/08-er-operations.png)

![Platform tables](diagrams/png/09-er-platform-people-finance.png)

### Till database

![Till database](diagrams/png/10-er-pos-sqlite.png)

Tables: meta, staff, role_permissions, pin_lockout, audit_log, menu_row, orders, order_lines, outbox, shifts, cash_movements, payments, kitchen_tickets, tax_documents, customer_cache, promotion_cache, voucher_cache, voucher_campaign_cache, voucher_local_use, voucher_sales, attendance.

## Key flows

### Taking an order and payment

![Order to payment](diagrams/png/12-seq-order-to-payment.png)

### Offline sync

![Offline sync](diagrams/png/13-seq-offline-sync.png)

| Endpoint | Purpose |
| --- | --- |
| GET /terminals/me | Check-in: features, stations, floor plans, reservations, update offer |
| GET /terminals/me/staff | Staff and role permissions for offline PIN checks |
| GET /sync/pull?cursor= | Menu changes since the cursor |
| POST /sync/push | Outbox events; per-event answer APPLIED, DUPLICATE, STALE or REJECTED; tax recheck flags never refuse a sale |
| GET /sync/customers, /sync/promotions, /sync/documents | Caches for customer lookup, promotions, vouchers and issued tax documents |

### Tax invoice

![Tax invoice](diagrams/png/14-seq-tax-invoice.png)

> **Note:** DineFlow is not IRD-approved software. RAMIS transmission is a stub (RAMIS_ADAPTER=stub) because IRD has not published the Web API specification. Issued documents are filed manually by CSV export or the IRD e-Service and recorded as FILED_MANUALLY.

### States

![State machines](diagrams/png/15-state-machines.png)

## Security design

| Threat / need | Control |
| --- | --- |
| One restaurant seeing another's data | Tenant context guard on every request; tenantId on every query; e2e isolation tests |
| Stolen till PC | SQLCipher database, key in DPAPI; mark terminal LOST so its secret stops working; PIN lockout |
| Malicious web content in the till | Electron context isolation, sandbox, CSP, no remote code, navigation blocked, typed IPC only |
| Fake update | SHA-512 check and publisher (code-signing) check before installing |
| Session theft | HTTP-only cookies, short JWT lifetimes, refresh tokens, auth cookie prefixes, CORS allow-list |
| Brute force | Rate limits, CAPTCHA option, PIN lockout |
| Unsafe production settings | API refuses to start if a secret is missing or weak, an address is not https, or RAMIS_ADAPTER=fake |
| Insider misuse | Role permissions, manager PIN approvals, second approval for large point changes, audit logs |

## Deployment

![Deployment](diagrams/png/03-deployment.png)

Steps: [go-live](go-live.md). Daily work: [operations](operations.md).

## Quality and testing approach

- Unit tests (Vitest) for engines, services and till code; API end-to-end tests against a throw-away PostgreSQL; Electron smoke test on Windows at 1024 × 768.
- CI on every push: build, typecheck, lint, unit, e2e, Windows smoke, API image. Release workflow builds the installer from a pos-v* tag.
- Golden tax cases shared by till and cloud.
- Manual checks on a real till before go-live: [testing](testing.md).
