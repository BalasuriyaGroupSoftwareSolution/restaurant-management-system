# DineFlow requirements

What DineFlow must do, with an identifier for each requirement so that tests and change requests can point to it.

## Introduction

### Purpose

This Software Requirements Specification (SRS) describes what DineFlow must do. It is the baseline for design, testing and acceptance. Each requirement has an identifier (for example **FR-ORD-03**) so that test cases, release notes and change requests can point to it.

Status and wording were last checked against version 1.0.0 (30 December 2026).

### Product scope

DineFlow is a multi-tenant restaurant management product sold as a subscription (SaaS) by Balasuriya Group Software Solutions. It has two parts:

- **DineFlow Cloud**: one hosted API and web back office shared by all restaurants (each restaurant is a tenant), plus public pages for online ordering, kiosks, waiter phones, table booking and guest feedback.
- **DineFlow POS**: a till for Windows PCs, tablets (in the browser) and Android (as an app) that keeps working with no internet and sends its work to the cloud when it can.

The first market is Sri Lanka. Tax rules are kept in a country pack so that other countries can be added without changing the core.

### Definitions

| Term | Meaning |
| --- | --- |
| Tenant / restaurant | One customer business. All of its data is kept apart from other tenants. |
| Branch | A location of a restaurant. Owns its tax invoice series code (QQQQ) and its tills. |
| Till / terminal | A Windows PC or a tablet running DineFlow POS, paired with one branch. |
| Outbox | The till's list of changes waiting to be sent to the cloud. Each has a unique idempotency key. |
| Receipt | A sales receipt printed by the till. It is not a VAT tax invoice. |
| Tax invoice | A VAT tax invoice in the Sri Lanka format, issued only by the cloud (TaxDocumentService). |
| Commercial invoice | An invoice for a buyer who is not VAT-registered, issued by the cloud. |
| Credit / debit note | A document that corrects an issued tax invoice. |
| IRD / RAMIS | Sri Lanka Inland Revenue Department and its Revenue Administration Management Information System. |
| Feature key | The name of a module that a plan or add-on switches on, for example voucher.corporate. |
| Platform admin | A Balasuriya Group staff member who manages restaurants, plans and releases (SUPER or SUPPORT). |

### References

- Sri Lanka IRD: Gazette Extraordinary 2481/22 (tax invoice format), Gazette 2500/106 (effective date 1 October 2026), VAT (Amendment) Act No. 14 of 2026 section 64B, RAMIS Web API Quick Guide v0.1.
- [Architecture](architecture.md), [testing](testing.md), [features and plans](features.md).

## Overall description

### Product perspective

![System context](diagrams/png/01-system-context.png)

DineFlow Cloud is the system of record for menus, staff, customers, vouchers, tax documents and reports. Each till keeps an encrypted local copy of what it needs to sell, so that a lost internet connection never stops service.

### User classes

| User | Where | What they do |
| --- | --- | --- |
| Platform admin (SUPER, SUPPORT) | Back office, Platform area | Restaurants, plans, modules, add-on requests, subscriptions and payments, backups, POS releases |
| Owner | Back office | Everything for their restaurant, including setup, billing and add-ons |
| Admin | Back office | Same as owner except buying add-ons |
| Manager | Back office and till | Daily running: menu, stock, staff, promotions; approves voids, refunds and large discounts on the till with a PIN |
| Accountant | Back office | Reports, tax invoices, voucher money and corporate settlements; read-only elsewhere |
| Cashier | Till | Orders, payments, shift open and close, tax invoice requests, voucher redemption and sale; discounts up to 10 % |
| Waiter | Till or waiter phone | Take orders; void before send |
| Kitchen | Kitchen screen | Start, ready and bump tickets |
| Guest / customer | Public pages, kiosk, receipt QR | Order online or at a kiosk, track an order, book a table, give feedback, unsubscribe |
| Corporate client | Outside the system | Receives settlements and employee meal vouchers |

### Operating environment

- Till: Windows 10 or 11 PC with a 1024 × 768 screen or larger, or a tablet of 10 inches or more (Android 8 or later for the app). ESC/POS receipt and kitchen printers, optional cash drawer. The Windows installer is per user and needs no admin rights.
- Back office and public pages: current Chrome, Edge, Firefox or Safari, desktop or tablet; kiosk and waiter pages also on phones.
- Cloud: Linux server running the API as a Docker image (Node 22), PostgreSQL 17, Redis 7, S3-compatible storage, SMTP email.

### Constraints

- Approved stack (4 Dec 2026): Electron, React, Vite, SQLite, NestJS, TypeORM, PostgreSQL, pnpm and Turborepo, offline outbox sync.
- Sri Lanka VAT and RAMIS rules must be followed from official IRD sources only. DineFlow must **never be described as IRD-approved**.
- Receipts, commercial invoices and VAT tax invoices are separate documents. The till never issues a VAT tax invoice.
- Offline VAT tax invoices and per-till invoice numbering are not used unless IRD confirms they are allowed.
- Tax logic lives in a pluggable country pack (tax-country-lk), never in screens.
- Money is held as whole cents (integers); never floating point.

### Assumptions and dependencies

- IRD has not published the RAMIS Web API specification or the section 64B secured-POS rules. Until it does, tax documents are filed manually (CSV or e-Service) and the RAMIS adapter is a stub.
- Hosting, a domain, a code-signing certificate and an SMTP account are bought or set up by Balasuriya Group before launch. Social sign-in keys and an Anthropic API key are optional.
- SMS, WhatsApp, direct Xero/QuickBooks and online card payments by guests need outside accounts and are not built. Subscription payment by PayHere is built and needs a merchant account.

## Functional requirements

Priority: **M** = must (in the first release), **S** = should, **C** = could / later. Status: **Built**, **Partial**, or **Not built**.

### Accounts, tenancy and security

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-TEN-01 | A person can sign up with email and password and confirm the email address. Google, Facebook and GitHub sign-in are optional and need keys. | M | Built |
| FR-TEN-02 | A signed-up user can create a restaurant and becomes its OWNER. | M | Built |
| FR-TEN-03 | A restaurant has one or more branches; each branch has a unique tax invoice series code (QQQQ). | M | Built |
| FR-TEN-04 | Every request is limited to the user's restaurant; one tenant can never read or change another tenant's data. | M | Built |
| FR-TEN-05 | Each role has a versioned list of permissions and a maximum discount; owners can change roles except OWNER; changes are audited. | M | Built |
| FR-TEN-06 | A top-bar switcher selects the restaurant and branch that every back-office page uses. | M | Built |
| FR-TEN-07 | Sign-in has rate limits and an optional CAPTCHA; sessions use HTTP-only cookies with short-lived JWTs and refresh tokens. | M | Built |

### Menu and catalogue

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-MENU-01 | Managers create categories, products, prices per branch, sizes and modifier groups with minimum and maximum choices. | M | Built |
| FR-MENU-02 | Products have a tax setting (inclusive or exclusive, taxable, exempt or zero-rated) taken from the country pack. | M | Built |
| FR-MENU-03 | Products can have photos stored in S3; the till shows photos and a smart grid. | S | Built |
| FR-MENU-04 | Every menu change creates a new version; tills download only changes (cursor). | M | Built |
| FR-MENU-05 | Franchise head office can send its menu to franchisees as versions. | C | Built |

### Till (POS) selling

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-POS-01 | A till is paired with a branch using an 8-character code from the back office; the device secret is stored with Windows DPAPI. | M | Built |
| FR-POS-02 | Staff sign in with a PIN, checked offline against a synced copy; repeated wrong PINs lock the user out for a time. | M | Built |
| FR-POS-03 | The till database is encrypted (SQLCipher) and keeps local backups. | M | Built |
| FR-POS-04 | Orders can be walk-in, dine-in (table, guests), takeaway or delivery; the till remembers the last order type. | M | Built |
| FR-POS-05 | Every order change is saved in one SQLite transaction together with its outbox row before the screen shows success. | M | Built |
| FR-POS-06 | Prices, promotions and tax are calculated on the till by the same engines the cloud uses (golden cases). | M | Built |
| FR-POS-07 | Voids after sending, refunds, price overrides and discounts above the role limit need a manager PIN on the same screen. | M | Built |
| FR-POS-08 | Payments: cash, card (approval number), split payments, vouchers and loyalty points; change due. | M | Built |
| FR-POS-09 | Shifts with opening float, cash in and out, counted cash and a Z-report. | M | Built |
| FR-POS-10 | The till prints receipts numbered per till (for example T1-000001). A failed print never undoes a sale. | M | Built |
| FR-POS-11 | A customer can ask for a VAT tax invoice at the till; the request is queued and the cloud issues it. | M | Built |
| FR-POS-12 | Staff clock in and out on the sign-in screen. | S | Built |
| FR-POS-13 | The till takes in online, kiosk and waiter orders. | S | Built |
| FR-POS-14 | The till fits a 1024 × 768 screen. | M | Built |
| FR-POS-15 | The full till also runs on a tablet with no Windows PC: in the browser, and as an Android app with direct printing, cash drawer and shop Wi-Fi screens. | M | Built, not yet tried on a real tablet |
| FR-POS-16 | A customer display shows items, total and change on a second monitor, tablet or phone, without the customer's personal details. | S | Built |
| FR-POS-17 | A bill can be split by item, and two open bills can be joined. | S | Built |
| FR-POS-18 | Each branch sets a service charge from 0 to 30%, worked out after discounts. | S | Built; its VAT treatment must be confirmed |
| FR-POS-19 | Staff mark an item sold out for the whole branch from the till. | S | Built |

### Offline and synchronisation

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-SYNC-01 | The till sells with no internet: sign in, orders, payments, kitchen tickets, receipts and shifts. | M | Built |
| FR-SYNC-02 | The outbox pusher sends batches under 1 MB, with backoff from 5 s to 5 min; a row is marked SYNCED only after the cloud answers. | M | Built |
| FR-SYNC-03 | The cloud applies each event once (idempotency key) and answers APPLIED, DUPLICATE, STALE or REJECTED; a newer version wins. | M | Built |
| FR-SYNC-04 | Rejected events are kept on the till with the reason for a manager. | M | Built |
| FR-SYNC-05 | Tills pull menu, staff, roles, customers, promotions and vouchers by cursor and work from the cached copy. | M | Built |
| FR-SYNC-06 | A suspended restaurant's tills keep selling and checking in; only uploads are refused until it is reactivated. | M | Built |
| FR-SYNC-07 | Kiosk and waiter phones keep working offline with their own outbox and send orders when back online. | S | Built |

### Kitchen

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-KDS-01 | Sending an order creates kitchen tickets per station; tickets print on the station printer or show on a kitchen screen. | M | Built |
| FR-KDS-02 | Kitchen screens move tickets NEW → PREPARING → READY → DONE; voided lines cancel tickets. | M | Built |
| FR-KDS-03 | One branch-hub till serves kitchen screens on the shop Wi-Fi; other tills send tickets to the hub; the cloud is a fallback relay. | S | Built |
| FR-KDS-04 | Stations have target times; a kitchen performance report shows preparation times. | S | Built |

### Tax documents (Sri Lanka)

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-TAX-01 | The cloud issues tax invoices, commercial invoices, credit notes and debit notes numbered YYMMM_QQQQ_XXXXX from one sequence per branch, using a row lock. | M | Built |
| FR-TAX-02 | Invoice requests are WAITING until the order reaches the cloud, then ISSUED, or BLOCKED with a reason (missing data, past 28 days); owners fix and retry. | M | Built |
| FR-TAX-03 | The 28-day legal limit for issuing is checked and shown. | M | Built |
| FR-TAX-04 | Every issued document is queued for RAMIS; with the stub adapter it waits for manual filing; retries 1, 2, 4 … 60 min. | M | Built (stub) |
| FR-TAX-05 | Tax documents can be exported as CSV and marked FILED_MANUALLY. | M | Built |
| FR-TAX-06 | Sending to RAMIS for real. | M | Not built: waits for IRD |
| FR-TAX-07 | Tax rounding follows the documented default for open IRD question Q10 (VAT per rate on the order total, half-up, 2 decimals). | M | Built |

### Back office, reports and stock

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-BO-01 | Dashboard with Today, Yesterday, 7 and 30 days, KPIs, hourly chart, alerts, best sellers and recent orders. | M | Built |
| FR-BO-02 | Orders list and detail; sales reports by day, product, payment and shift; CSV export. | M | Built |
| FR-BO-03 | Stock items, counts, receiving, low-stock alerts; recipes take stock out as dishes are sold. | M | Built |
| FR-BO-04 | Suppliers, purchase orders, goods received and supplier balances; reorder suggestions. | S | Built |
| FR-BO-05 | Dish cost, food cost, waste report, branch transfers, batches with expiry and recipe versions. | S | Built |
| FR-BO-06 | Finance: cash book, petty cash, card settlements, profit and loss; balanced daily journal export with own account codes. | S | Built |
| FR-BO-07 | Analytics, regions, menu engineering, forecasts, guest feedback and market insights. | C | Built |
| FR-BO-08 | Ask DineFlow: questions about sales and stock answered by Claude, read-only. | C | Built (needs API key) |

### Customers, promotions, loyalty and vouchers

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-CRM-01 | Customer list and profiles, found by phone on the till; marketing consent recorded; erase on request. | M | Built |
| FR-CRM-02 | Promotion engine: percentage and fixed discounts, happy hours, combos, coupons, customer groups; approval before going live. | M | Built |
| FR-CRM-03 | Loyalty points earned on every bill and used as a discount; tiers, bonus rules, rewards catalogue; second approval for large manual changes. | M | Built |
| FR-CRM-04 | Voucher campaigns: discount and gift vouchers, bulk generation, QR print sheets, CSV export, redemption on the till including limited offline use. | M | Built |
| FR-CRM-05 | Gift voucher value is a liability, not a sale; expired prepaid value stays a liability. | M | Built |
| FR-CRM-06 | Corporate accounts and agreements (prepaid, postpaid, allowance, allocation), employee allocations and settlements. | S | Built |
| FR-CRM-07 | Email campaigns to customers who agreed, with unsubscribe; scheduled, birthday and win-back emails. | S | Built |
| FR-CRM-08 | SMS and WhatsApp messages. | C | Not built: needs accounts |

### Service and ordering channels

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-SVC-01 | Floor plans and tables, a Tables view on the till, moving an order to another table. | S | Built |
| FR-SVC-02 | Reservations, walk-in waiting list and a public booking page. | S | Built |
| FR-SVC-03 | Online store per branch for pickup and delivery, order tracking link, customer accounts and orders for later. | S | Built |
| FR-SVC-04 | Self-service kiosk and waiter phone pages, connected once with a link from the back office. | S | Built |
| FR-SVC-05 | Delivery zones, fees, drivers and delivery status. | S | Built |
| FR-SVC-06 | Meal plans (prepaid, renewals) and catering orders with packages and event costing. | C | Built |
| FR-SVC-07 | Online card payments by guests. | C | Not built: needs gateway |

### Staff

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-HR-01 | Staff members with roles and till PINs. | M | Built |
| FR-HR-02 | Attendance from tills, weekly rosters, leave requests, payroll hours export, overtime rules and staff meals. | S | Built |

### Platform (vendor) administration

| ID | Requirement | Pri. | Status |
| --- | --- | --- | --- |
| FR-PLT-01 | Platform admins (SUPER, SUPPORT) list restaurants, suspend and reactivate them, and see subscriptions. | M | Built |
| FR-PLT-02 | Plans Starter, Professional and Enterprise (codes STARTER, BUSINESS, CHAIN) with prices in LKR, limits and feature keys. | M | Built |
| FR-PLT-03 | Self sign-up gets a 14-day trial (configurable) or invite-only mode. | M | Built |
| FR-PLT-04 | A daily job at 00:30 moves subscriptions TRIAL/ACTIVE → PAST_DUE → SUSPENDED after a 7-day grace; reminders by email. | M | Built |
| FR-PLT-05 | Subscription invoices, manual payment recording (bank, cheque), and recurring card payment by PayHere. | M | Built |
| FR-PLT-06 | Modules & Add-ons: restaurants request add-ons; admins approve, grant or set trials. | S | Built |
| FR-PLT-07 | Nightly backups at 01:00 with 30-day retention; Platform > Backups lists, downloads and runs backups. | M | Built |
| FR-PLT-08 | POS releases: upload installer URL and SHA-512, staged rollout %, tills install when idle; manager can install now or postpone up to 3 days. | M | Built |

## Non-functional requirements

| ID | Quality | Requirement | How it is met / checked |
| --- | --- | --- | --- |
| NFR-01 | Availability of selling | A till must keep selling for at least a full trading day with no internet. | Local SQLite source of truth; outbox; offline PIN check; automated tests |
| NFR-02 | No data loss | No sale may be lost because of a crash, power cut or network failure. | synchronous = FULL, one transaction with the outbox row, SYNCED only on answer |
| NFR-03 | Idempotency | Sending the same change twice must not create duplicates. | UUIDv7 idempotency key, unique sync_event key, DUPLICATE answer |
| NFR-04 | Security | Tenant isolation, encrypted till database, device secret in DPAPI, Electron context isolation, sandbox and CSP, HTTP-only cookies, rate limits. | Automated tests; production check refuses unsafe settings |
| NFR-05 | Auditability | Voids, refunds, discounts, role changes, manual point changes and logins are audited with who approved them. | audit_log on till and cloud |
| NFR-06 | Performance | Adding a line on the till responds in under 200 ms on a typical PC; sync batches stay under 1 MB. | Engines run locally; batch limit in outbox pusher |
| NFR-07 | Usability | Till screens fit 1024 × 768 and work by touch; back office uses one consistent layout and language. | Electron smoke test at 1024 × 768 |
| NFR-08 | Correctness of money | Money in whole cents; tax lines always add up to the total; till and cloud give the same answer. | 11 golden Sri Lanka cases run in both |
| NFR-09 | Maintainability | Typed monorepo, shared packages, lint and type checks in CI, migrations not synchronize. | CI: build, test, e2e, Windows smoke, API image |
| NFR-10 | Recoverability | Cloud backups nightly with checksum; restore tested monthly; till keeps its own encrypted backups. | BackupService; [operations](operations.md) |
| NFR-11 | Portability (tax) | New countries are added as a country pack without changing core code. | tax-core / tax-country-lk split |
| NFR-12 | Privacy | Marketing only to customers who agreed; unsubscribe link; customer export needs its own permission. | customer.export permission; consent fields |

## External interfaces

| Interface | Direction | Description |
| --- | --- | --- |
| Till ↔ Cloud API | Both | HTTPS. Pairing, GET /terminals/me, /sync/pull, /sync/push, /sync/customers, /sync/promotions, /sync/documents, POS update check. Device secret authentication. |
| Browser ↔ Cloud API | Both | HTTPS JSON, cookie sessions, CORS limited to ALLOWED_ORIGINS. |
| Till ↔ printers | Out | ESC/POS receipt and kitchen tickets over USB or network; Bluetooth too in the Android app. A tablet browser uses its own print window. |
| Hub till ↔ kitchen screens | Both | Shop Wi-Fi, hub server on port 7420; cloud relay as fallback. |
| Cloud → SMTP | Out | Confirmation, reminder, campaign and alert emails (Nodemailer queue). |
| Cloud → S3 storage | Out | Menu photos, media, backups, tax document archive. |
| Cloud → RAMIS | Out | Stub only. Real adapter waits for the IRD specification. |
| Cloud → Anthropic API | Out | Ask DineFlow questions (read-only data); needs ANTHROPIC_API_KEY. |
| Cloud ↔ PayHere | Both | Subscription checkout, signed payment notices, cancelling. |
| Cloud ← OAuth providers | In | Google, Facebook and GitHub sign-in (optional). |

## Open questions and risks

| # | Item | Owner | Effect until answered |
| --- | --- | --- | --- |
| 1 | RAMIS Web API specification and onboarding (IRD). | IRD / Balasuriya Group | Manual filing by CSV or e-Service |
| 2 | Section 64B secured-POS rules (date not prescribed). | IRD | Till issues receipts only |
| 3 | IRD questions Q1, Q3–Q8, Q10, Q11 including rounding and showing VAT on receipts. | Tax adviser | Documented defaults in the country pack |
| 4 | Hosting, domain and code-signing certificate. | Balasuriya Group | No live service; unsigned installer shows SmartScreen |
| 5 | SMS, WhatsApp, accounting and card payment accounts. | Balasuriya Group | Those modules stay off |
| 6 | VAT on the service charge, and SSCL (not in DineFlow). | Tax adviser | Keep the service charge at 0% until answered; a business liable for SSCL works it out outside DineFlow |
