# Vouchers, bulk generation and corporate benefits: audit, gap report and plan

Stage 0 of the voucher work (13 December 2026), branch `feat/vouchers-corporate`
(made from `feat/customer-intelligence`, which is not merged yet).

It says what DineFlow already has, what is missing, how the voucher module will
be built on top of it, and which business questions the owner must answer
before the parts that depend on them are built.

> Nothing in this file is tax or legal advice. DineFlow never claims IRD
> approval. Every money rule that touches tax or accounting is a **setting the
> restaurant can review**, with a safe default.

---

## 1. Audit: what exists today

| Area | Where | What it does today | Use for vouchers |
| :--- | :--- | :--- | :--- |
| Promotion engine | `packages/promotion-core` | Pure engine shared by till and cloud. 15 types: `PERCENTAGE`, `FIXED_AMOUNT`, `BOGO`, `BUY_X_GET_Y_FREE`, `BUY_X_GET_Y_DISCOUNT`, `FREE_PRODUCT`, `COMBO`, `QUANTITY`, `CATEGORY`, `PRODUCT`, `MIN_ORDER`, `TIME`, `DAY_OF_WEEK`, `CUSTOMER`, `SEGMENT`. Branch list, dates, hours, weekdays, min spend, max discount, budget, per-customer limit, stacking rules. Output feeds the tax engine as discounts. | **Reuse as is** for every discount-type voucher. |
| Promotions in the cloud | `apps/api/src/promotions` | Draft → approval → active flow, versions (`promotion_revision`), cloud re-check of every till order (`promotion-check.service.ts`), redemptions (`promotion_redemption`, VALID / FLAGGED / REVERSED). | **Reuse**. A discount voucher campaign *is* a promotion with unique codes. |
| Unique coupon codes | `promotions/coupons.service.ts`, table `coupon` | Up to 1,000 codes per click, 6 random characters from `crypto.randomInt`, optional prefix, per-code use limit, expiry, customer, void. Tills keep up to 20,000 codes offline. A code used too often offline is **flagged, never refused**. | **Extend**: longer codes, campaign link, CSV export, printable sheets, bulk void, rate limit. |
| Customers and groups | `apps/api/src/customers`, `tenancy/entities/customer.entity.ts` | Profiles, groups (segments), first-visit and spend figures, offer suggestions a manager approves. | **Reuse** for customer-specific and first-visit vouchers. |
| Loyalty | `apps/api/src/loyalty` | Points ledger (`loyalty_transaction`) with an idempotent key per order, reversal on refund/void, pending offline points on the till. | **Copy the pattern** for the stored-value ledger. |
| QR / barcode | `product.barcode` only | Barcode field on products (typed or scanned as text). No QR or barcode **generation** anywhere. The till reads a USB scanner as keyboard input. | **Build** QR/barcode generation in the cloud. Till scanning = keyboard wedge into a code box (no new hardware code). |
| Subscription and billing | `apps/api/src/platform` (Stage 13, on `main`) | Plans `STARTER`, `BUSINESS`, `CHAIN` with prices, `maxBranches`, `maxTerminals`. `plan.features` is a list of **marketing bullet points, not enforced**. Subscription states TRIAL / ACTIVE / PAST_DUE / SUSPENDED / CANCELLED, invoices, hand-recorded payments, event log. | **Extend** with a real feature entitlement service and add-ons. |
| Feature permissions | `shared-types/tenancy.ts`, `PermissionGuard` | Roles OWNER > ADMIN > MANAGER > CASHIER > WAITER > KITCHEN. Permission strings per role, editable per tenant, synced to tills. Branch-limited staff (`assertBranchAccess`). No ACCOUNTANT role. | **Extend** with voucher permissions and an ACCOUNTANT role. |
| Audit log | `apps/api/src/audit` (cloud), `audit_log` (till SQLite) | Who did what, when. | **Reuse** for every voucher action. |
| Offline sync | `pos/main/cloud/outbox-push.ts`, `api/src/sync` | Outbox with idempotency key per event, retries with back-off, cloud keeps highest order version, DUPLICATE / STALE answers. Promotions and coupons pulled to the till; paused after 24 h without a pull. | **Reuse** the outbox; redemptions travel inside the order like loyalty does. |
| Payments and refunds | `pos/main/pos/order-service.ts`, `shared-types/orders.ts` | Tenders: `CASH`, `CARD_TERMINAL`, `CARD_INTEGRATED`. Split payments allowed. **Refunds are whole-order only.** Shift totals by method. | **Extend** with a `VOUCHER` tender for stored value. |
| Tax | `packages/tax-core`, `tax-country-lk` | One `calculateOrder()`; discounts lower the taxable amount. VAT invoices issued by the cloud only. | Discount vouchers = discounts (already handled). Stored value = payment, tax untouched. |
| Rate limiting | `@nestjs/throttler` with Redis storage | Already wired in the API. | **Reuse** for wrong-code attempts. |
| CSV export | `tax-documents.controller.ts` | One CSV download exists. | **Copy** the pattern. |
| Kiosk and Waiter apps | — | **Not in the repository.** Only `apps/api`, `apps/web`, `apps/pos`. | Out of scope; `voucher-core` is written so they can use it later. |

Things that shape the design:

1. **There is no order-line table in the cloud**; lines live in `sales_order.snapshot`. Voucher redemptions get their own table so reports do not have to read snapshots.
2. **Refunds are whole-order only.** Reversing a voucher means reversing the whole order (balance or use given back). Partial refunds are a separate piece of work.
3. **New migrations run by themselves** on the owner's dev API (it watches this folder). Every migration is final once saved.

---

## 2. Gap analysis

| Feature | Existing status | Required action |
| :--- | :--- | :--- |
| Normal discount vouchers (%, fixed, free item, BOGO) | Partial (promotion + unique codes) | **Reuse** engine, **extend** codes |
| Fixed-value vouchers that are *paid for* (LKR 1,000 sold or given by a company) | Missing | **Build** (stored value, see 3.2) |
| Gift vouchers / stored value, partial use, balance | Missing | **Build** (ledger like loyalty) |
| Promotional vouchers: category, product, min spend, time, customer, group | Existing in promotion engine | **Reuse** |
| First-visit vouchers | Partial (customer figures exist, no rule) | **Extend** promotion-core with a `firstVisitOnly` condition |
| Bulk generation | Partial (1,000 per click, 6 chars) | **Extend**: campaigns, batches up to plan limit, 12-char codes, background job for big batches |
| QR code / barcode generation | Missing | **Build** (cloud, library `qrcode` + `bwip-js`, both MIT) |
| CSV / Excel export, printable sheets | Missing | **Build** (CSV opens in Excel; print sheet = HTML page printed to PDF) |
| Campaign reporting | Partial (coupon report per promotion) | **Extend** |
| Individual / bulk cancellation | Partial (single void) | **Extend** (bulk, with permission and reason) |
| Corporate accounts and agreements | Missing | **Build** |
| Employee allocation and monthly allowance | Missing | **Build** |
| Corporate settlement (prepaid draw-down, postpaid statement) | Missing | **Build**, rules as settings |
| POS redemption screen | Partial (coupon code box in promotions panel) | **Build** a voucher box on the Pay dialog, scan or type |
| `VOUCHER` tender on the till | Missing | **Build** (sync contract change: add, never rename) |
| Offline redemption | Partial (coupons offline, double use flagged) | **Extend** with risk limits per campaign and conflict handling for balances |
| Duplicate submission protection | Existing (outbox idempotency, per-order keys) | **Reuse** |
| Subscription feature entitlements | Missing (`plan.features` is text) | **Build** central `EntitlementService` |
| Add-on requests and activation | Missing | **Build** |
| Feature limits and usage | Partial (branches, tills only) | **Build** generic limits + usage records |
| ACCOUNTANT role | Missing | **Build** (back office only, cannot sign in on a till) |
| Voucher permissions | Missing | **Build** (new permission strings) |
| Rate limiting on wrong codes | Partial (throttler exists) | **Extend** with a per-till and per-tenant wrong-code counter |
| Voucher financial reports (face value vs redeemed vs liability) | Missing | **Build** |
| Selling a gift voucher on the till | Missing | **Later stage** (needs a non-revenue line type and receipt wording) |
| Partial refunds | Missing | Out of scope (whole-order refund reverses the voucher) |
| Kiosk / Waiter redemption | Apps do not exist | Out of scope |

---

## 3. Architecture

### 3.1 One engine, two kinds of voucher

The same campaign, code and redemption tables serve every voucher. What
differs is **how the voucher affects the bill**, chosen per campaign:

| Redeems as | Used for | Effect on the bill | Tax | Money owed |
| :--- | :--- | :--- | :--- | :--- |
| **DISCOUNT** | Free promotional vouchers: 10 % off, LKR 500 off, free drink, BOGO, first visit | The promotion engine takes it off the price, like today | Lower taxable amount (existing tax engine) | Nobody pays; it is a cost of marketing |
| **PAYMENT** (stored value) | Gift vouchers that were sold, corporate meal vouchers, employee allowances | A `VOUCHER` tender pays part or all of the bill | Bill taxed in full as normal; the voucher only pays it | Prepaid: comes out of money already received (liability). Postpaid: the company owes it (receivable) |

Discount vouchers keep using `promotion` + `coupon`. A campaign of type
DISCOUNT simply owns one promotion with unique codes, so nothing in the
promotion engine, cloud re-check or reports is duplicated.

Stored-value vouchers are new: a `voucher` row with a balance and a ledger.

### 3.2 New package: `packages/voucher-core`

Pure TypeScript, no database, shared by the till and the cloud (like
`tax-core` and `promotion-core`). It holds:

- `generateCode()` — 12 characters from a 31-letter alphabet (no 0/O, 1/I/L) using
  Node's CSPRNG, shown as `XXXX-XXXX-XXXX`, plus 1 check character so typing
  mistakes are caught before any lookup (about 59 bits of randomness).
- `parseScan()` — accepts a typed code, a scanned barcode or a QR payload
  (`DFV1:<code>`), normalises case and dashes, checks the check character.
- `checkVoucher()` — status, dates, branch, minimum bill, products and categories,
  balance, use count, offline risk rule; returns OK or a reason the cashier can read.
- `planRedemption()` — how much to take: `min(balance, bill due, per-visit cap)`.
- `offlineDecision()` — whether a till may accept the voucher without the cloud.

### 3.3 API modules (NestJS)

| Module | Folder | Owns |
| :--- | :--- | :--- |
| `EntitlementsModule` | `apps/api/src/entitlements` | features, plan features, add-ons, requests, usage, history; `@RequiresFeature()` guard |
| `VouchersModule` | `apps/api/src/vouchers` | campaigns, batches, vouchers, ledger, redemptions, exports, QR images, till pull and online reserve |
| `CorporateModule` | `apps/api/src/corporate` | corporate accounts, agreements, employees, allocations, settlements |

All three reuse `TenantContextGuard`, `PermissionGuard`, `AuditService` and
`TenantOwnedEntity`. Sync stays in `api/src/sync`: `sync-push.service.ts`
calls `vouchers.afterOrder()` next to `promotions.afterOrder()` and
`loyalty.afterOrder()`.

### 3.4 Database (PostgreSQL, all with `tenantId`)

```
plan ─┬─< plan_feature >── feature ──< tenant_feature (add-on / override) >── tenant
      │                         └──< feature_request
      └─ (existing)                    feature_usage, entitlement_event

voucher_campaign ──< voucher_batch ──< voucher ──< voucher_ledger
     │   │                                  │
     │   └── promotion (DISCOUNT campaigns) └──< voucher_redemption >── sales_order
     │
     └── corporate_agreement >── corporate_account ──< corporate_employee
                │                                        │
                └──< corporate_allocation >──────────────┘
                └──< corporate_settlement ──< corporate_settlement_line
```

| Table | Key columns | Notes |
| :--- | :--- | :--- |
| `feature` | `key` (PK, e.g. `voucher.bulk_generation`), name, description, `addonMonthlyMinor`, `limitKeys` | Platform-wide, not tenant-owned |
| `plan_feature` | planId, featureKey, `limits` jsonb | Which plan gives which feature, with limits such as `maxBatchSize` |
| `tenant_feature` | tenantId, featureKey, status `REQUESTED/APPROVED/REJECTED/ACTIVE/SUSPENDED/CANCELLED`, source `ADDON/TRIAL/GRANT`, `trialEndsAt`, `priceMinor`, `limits` | Unique (tenantId, featureKey) |
| `feature_request` | tenantId, featureKey, requestedBy, note, status, decidedBy, decidedAt | A request is not an activation |
| `feature_usage` | tenantId, featureKey, `period` (YYYY-MM), counter, amount | For monthly allowances, upserted in the same transaction as the work |
| `entitlement_event` | tenantId, featureKey, action, by, detail | History, never deleted |
| `voucher_campaign` | name, kind `DISCOUNT/STORED_VALUE`, purpose `GENERAL/GIFT/CORPORATE/EMPLOYEE`, `faceValueMinor`, promotionId?, agreementId?, branchIds[], productIds[], categoryIds[], `minBillMinor`, `maxPerVisitMinor`, `partialUse`, `maxUses`, `startsOn`, `expiresOn`, `offlinePolicy`, `offlineLimitMinor`, status `DRAFT/ACTIVE/PAUSED/ENDED` | One engine for all |
| `voucher_batch` | campaignId, count, status `QUEUED/RUNNING/DONE/FAILED`, requestedBy | Big batches run as a BullMQ job |
| `voucher` | campaignId, batchId, `code` (unique per tenant), `codeHash` (unique), status `ACTIVE/REDEEMED/CANCELLED/EXPIRED`, `initialMinor`, `balanceMinor`, `usesCount`, customerId?, employeeId?, `lockedTerminalId`?, `expiresOn`, `version` | Balance changed only through the ledger, row locked `FOR UPDATE` |
| `voucher_ledger` | voucherId, type `ISSUE/REDEEM/REVERSE/ADJUST/EXPIRE/CANCEL`, `amountMinor` (+/-), `balanceAfterMinor`, `key` (unique), salesOrderId?, terminalId?, `occurredAt`, by, reason | The full history the brief asks for. `key` = `order:<id>:<paymentId>` makes it idempotent |
| `voucher_redemption` | voucherId, salesOrderId, branchId, terminalId, `appliedMinor`, `redeemedAt` (till time), `syncedAt`, mode `ONLINE/OFFLINE`, status `VALID/FLAGGED/REVERSED`, `flagReason` | Report table; conflicts show here |
| `corporate_account` | name, contact, email, phone, address, `tin`?, status, creditLimitMinor? | |
| `corporate_agreement` | accountId, model `PREPAID/POSTPAID/MONTHLY_ALLOWANCE/EMPLOYEE_ALLOCATION`, branchIds[], validity, `settlementRules` jsonb, status | Rules are settings the restaurant reviews |
| `corporate_employee` | accountId, name, employeeRef, phone?, status | Optional; only for allowances and allocations |
| `corporate_allocation` | agreementId, employeeId, period, `amountMinor` or `voucherCount`, voucherId | Monthly allowance = one voucher per employee per month |
| `corporate_settlement` | agreementId, period from/to, status `DRAFT/ISSUED/PAID/VOID`, totals, `documentNo` | Postpaid statement or prepaid draw-down report |
| `corporate_settlement_line` | settlementId, redemptionId, amount | Frozen copy so a statement never changes after it is issued |

Indexes: `(tenantId, code)` unique, `codeHash` unique, `(tenantId, campaignId, status)`,
`(tenantId, voucherId, occurredAt)` on the ledger, `(tenantId, salesOrderId)` on
redemptions, `(tenantId, agreementId, redeemedAt)` for settlements.

Retention: nothing with money in it is ever deleted. Cancelling sets a status.
Campaigns are archived, not deleted. Employees are deactivated; their name can
be erased on request while the amounts stay.

### 3.5 Till (SQLite)

| Table | Holds |
| :--- | :--- |
| `voucher_cache` | Vouchers this till may accept offline: code hash, campaign rules, balance at pull time, uses, expiry, lock to this till if any |
| `voucher_local_use` | What this till has taken from each voucher since the last pull (so a balance cannot be spent twice on the same till) |

Redemptions travel **inside the order** (`PosOrder.vouchers[]` and a `VOUCHER`
payment), through the existing outbox. No new sync channel.

### 3.6 Redemption flow

**Online (normal case)**

1. Cashier scans or types the code on the Pay dialog.
2. Till calls `POST /sync/vouchers/reserve` with an idempotency key, order id and amount.
3. Cloud locks the voucher row, checks tenant, branch, status, dates, rules and balance,
   writes a `REDEEM` ledger line with state *reserved* and answers with the amount and the new balance.
4. Till adds a `VOUCHER` payment. When the order is paid and synced, the reservation becomes final.
   If the order is cancelled, the till releases it (or it is released after 30 minutes).

**Offline** — see section 6.

### 3.7 Pages

**DineFlow Cloud (restaurant)**, new sidebar group *Vouchers*:

1. Voucher overview (figures and charts)
2. Campaigns (list, create, edit, pause, end)
3. Create single voucher
4. Bulk generation (form, progress, download CSV, print sheet)
5. Voucher lookup (search a code: status, balance, ledger)
6. Corporate accounts
7. Corporate agreements (model and settlement rules)
8. Employee allocation (upload CSV of employees, monthly allowance runs)
9. Redemption history (filters: branch, campaign, company, date, flagged)
10. Expired and cancelled vouchers
11. Voucher financial report (face value, redeemed, discounts, prepaid funds, outstanding liability, receivables)
12. Settlements (draft, issue, mark paid)
13. *Billing > Add-ons* (existing Billing page gets a tab)

**Platform (Balasuriya Group)**: *Features*, *Plan features* (tab on Plans),
*Add-on requests*, *Restaurant features* (tab on one restaurant), *Feature usage*.

**Till**: one *Voucher* button and a code box on the Pay dialog, a result card
(code, type, value, applied, balance left, expiry, result) and a plain error.
No admin screens on the till.

---

## 4. API endpoints

Restaurant (`/vouchers`, `/corporate`, JWT + tenant + permission + feature):

| Method and path | Permission | Feature |
| :--- | :--- | :--- |
| `GET/POST /vouchers/campaigns`, `GET/PATCH /vouchers/campaigns/:id` | `voucher.manage` | `voucher.basic` (+ `voucher.gift_card`, `voucher.corporate` by kind) |
| `POST /vouchers/campaigns/:id/activate`, `/pause`, `/end` | `voucher.manage` | as above |
| `POST /vouchers/campaigns/:id/batches` (bulk generate) | `voucher.bulk_generate` | `voucher.bulk_generation` + limit `maxBatchSize`, `monthlyVouchers` |
| `GET /vouchers/batches/:id` (progress) | `voucher.manage` | — |
| `GET /vouchers/campaigns/:id/export.csv` | `voucher.export` | `voucher.export` |
| `GET /vouchers/campaigns/:id/print` (HTML sheet) | `voucher.export` | `voucher.export` |
| `POST /vouchers` (single voucher) | `voucher.manage` | `voucher.basic` |
| `GET /vouchers?code=&campaignId=&status=` | `voucher.view` | `voucher.basic` |
| `GET /vouchers/:id`, `GET /vouchers/:id/ledger` | `voucher.view` | `voucher.basic` |
| `GET /vouchers/:id/qr.png`, `/barcode.png` | `voucher.view` | `voucher.basic` |
| `POST /vouchers/:id/cancel`, `POST /vouchers/cancel` (bulk, with reason) | `voucher.cancel` | `voucher.basic` |
| `POST /vouchers/:id/adjust` (balance correction, reason) | `voucher.override` | `voucher.gift_card` |
| `GET /vouchers/redemptions`, `POST /vouchers/redemptions/:id/resolve` | `voucher.view` / `voucher.override` | `voucher.basic` |
| `GET /vouchers/reports/overview`, `/financial`, `/campaigns`, `/branches` | `voucher.reports` | `voucher.basic`; branch and type breakdown `voucher.advanced_analytics` |
| `GET/POST/PATCH /corporate/accounts` | `corporate.manage` | `voucher.corporate` + limit `maxCorporateAccounts` |
| `GET/POST/PATCH /corporate/agreements` | `corporate.manage` | `voucher.corporate` |
| `GET/POST /corporate/accounts/:id/employees` (+ CSV upload) | `corporate.manage` | `voucher.employee_allocation` |
| `POST /corporate/agreements/:id/allocations` (run a month) | `corporate.manage` | `voucher.employee_allocation` |
| `GET/POST /corporate/agreements/:id/settlements`, `POST .../:sid/issue`, `/paid`, `/void` | `corporate.settle` | `voucher.corporate` |
| `GET /billing/features`, `POST /billing/feature-requests` | OWNER/ADMIN | — |

Till (`/sync/...`, device secret):

| Method and path | What |
| :--- | :--- |
| `GET /sync/vouchers?cursor=` | Vouchers and campaign rules this till may use offline |
| `POST /sync/vouchers/lookup` | Online check of one code (rate limited) |
| `POST /sync/vouchers/reserve`, `/release` | Online reservation with idempotency key |
| (existing) `POST /sync/push` | Paid order carries `vouchers[]` and `VOUCHER` payments |
| (existing) check-in | Answer adds the till's entitlement snapshot |

Platform (`/platform/...`, platform admin):

`GET/POST/PATCH /platform/features`, `PUT /platform/plans/:id/features`,
`GET /platform/feature-requests`, `POST /platform/feature-requests/:id/approve|reject`,
`GET /platform/tenants/:id/features`, `POST /platform/tenants/:id/features/:key/activate|suspend|cancel|trial`,
`GET /platform/feature-usage`.

---

## 5. Permissions and entitlements

### 5.1 New permission strings (added, never renamed)

`voucher.view`, `voucher.manage`, `voucher.bulk_generate`, `voucher.cancel`,
`voucher.export`, `voucher.redeem`, `voucher.override`, `voucher.reports`,
`corporate.manage`, `corporate.settle`.

### 5.2 Permission matrix (defaults; the restaurant can change all but OWNER)

| Permission | Owner | Admin | Manager | Accountant (new) | Cashier | Waiter | Kitchen |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `voucher.view` | ✓ | ✓ | ✓ | ✓ | – | – | – |
| `voucher.manage` | ✓ | ✓ | ✓ | – | – | – | – |
| `voucher.bulk_generate` | ✓ | ✓ | ✓ | – | – (special grant only) | – | – |
| `voucher.cancel` | ✓ | ✓ | ✓ | – | – | – | – |
| `voucher.export` | ✓ | ✓ | ✓ | ✓ | – | – | – |
| `voucher.redeem` (till) | ✓ | ✓ | ✓ | – | ✓ | – | – |
| `voucher.override` (manager PIN on the till) | ✓ | ✓ | ✓ | – | – | – | – |
| `voucher.reports` | ✓ | ✓ | ✓ | ✓ | – | – | – |
| `corporate.manage` | ✓ | ✓ | ✓ | – | – | – | – |
| `corporate.settle` | ✓ | ✓ | – | ✓ | – | – | – |

Platform super admin is not a restaurant role (as in Stage 13); it manages
features, plans and add-ons only.

ACCOUNTANT ranks between MANAGER and CASHIER for "who may grant which role",
but has no till permissions, so it cannot sign in on a till.

### 5.3 Entitlement service

One service, one question: `entitlements.check(tenantId, 'voucher.bulk_generation')`
returns `{ allowed, source: 'PLAN'|'ADDON'|'TRIAL'|'GRANT', limits, reason }`.

A feature is on when **the subscription is usable** (TRIAL, ACTIVE, PAST_DUE)
**and** (the plan has it **or** an add-on for it is ACTIVE / in trial). No
package name appears anywhere in the code; plans only map to feature keys in
`plan_feature`. Results are cached in Redis for 60 seconds and cleared on every
change. The till gets the list at check-in, so the Voucher button hides itself.

When a subscription is SUSPENDED, voucher **management** stops, but tills keep
redeeming vouchers customers already hold (the Stage 13 rule: never stop a till
in the middle of service).

### 5.4 Proposed package mapping (needs the owner's answer, decision 3)

| Feature key | Starter (Basic) | Business (Professional) | Chain (Enterprise) | Add-on? |
| :--- | :-: | :-: | :-: | :-: |
| `voucher.basic` (single vouchers, QR redemption, basic report) | – | ✓ | ✓ | ✓ |
| `voucher.discount` | – | ✓ | ✓ | ✓ |
| `voucher.gift_card` | – | ✓ | ✓ | ✓ |
| `voucher.export` | – | ✓ | ✓ | ✓ |
| `voucher.bulk_generation` | – | – | ✓ (limit 5,000 a batch) | ✓ |
| `voucher.corporate` | – | – | ✓ | ✓ |
| `voucher.employee_allocation` | – | – | ✓ | ✓ |
| `voucher.advanced_analytics` | – | – | ✓ | ✓ |
| `voucher.multi_branch` | – | – | ✓ | ✓ |

Existing promotions, shared and unique coupon codes and loyalty points stay on
for every plan (no restaurant loses something it already uses).

---

## 6. Offline redemption design

The rule the code follows: **a till only promises single use when something
actually enforces it.** Each campaign picks one of four offline policies:

| Policy | What the till does offline | Can it be used twice? | Good for |
| :--- | :--- | :--- | :--- |
| `ONLINE_ONLY` | Refuses: "This voucher needs the internet. Try again or take another payment." | No | High-value gift vouchers, corporate prepaid |
| `TERMINAL_LOCKED` | Accepts only vouchers locked to **this** till (set when issued, or on first online use) | No (only one till can ever take it) | Small venues with one till, kiosks |
| `LIMITED` (default) | Accepts a cached voucher up to the campaign's `offlineLimitMinor` (for example LKR 2,000), minus what this till has already taken from it; warns the cashier "Checked offline" | **Yes, possible across tills**, at most the limit per till; the cloud flags the second use | Corporate meal vouchers, promotional codes |
| `TRUST` | Accepts any cached voucher, flags conflicts later | Yes | Free low-value promotions only |

When two tills redeem the same voucher offline:

1. Both orders are kept (a sale is never undone by sync).
2. The cloud applies them in **till time order** (`redeemedAt`). The first is VALID.
   The second is VALID if the balance still covers it, otherwise FLAGGED with the overdrawn amount.
3. The balance never goes below zero in the books: the overdrawn part is recorded on the
   redemption as `overdrawnMinor`, not as a negative balance.
4. A manager sees flagged redemptions under *Redemption history > Needs review*, and
   resolves each one: absorb as a loss, bill the company (postpaid only), or note the
   cashier. Every decision is audited.
5. The redemption keeps the original till, staff member and till time.

Duplicate submissions cannot double-spend: the ledger key is
`order:<orderId>:<paymentId>`, unique in the database, and the outbox already
resends with the same idempotency key.

Cache rules: the till pulls vouchers of campaigns allowed offline at its branch
(only hashes of codes plus rules, never the full list for `ONLINE_ONLY`). Like
promotions, the cache stops working after 24 hours without a pull.

---

## 7. Security

- Codes from `crypto.randomInt` (CSPRNG), 12 characters + check character; never sequential.
  The database also stores `codeHash` (HMAC-SHA256 with a server key) so tills cache hashes, not codes.
- A QR code only carries the code (`DFV1:<code>`). The till never trusts it: it is always looked
  up in the cloud or in the till's own cache.
- Every query filters by `tenantId`; branch-limited staff are checked with `assertBranchAccess`;
  campaign branch lists are checked on every redemption. Cross-tenant vouchers do not exist
  (a future "shared arrangement" would be an explicit table, not a missing filter).
- Wrong-code limit: 10 wrong codes a minute per till and 100 per tenant, then a 5-minute
  pause and an audit line (Redis throttler).
- Balances change only through `voucher_ledger` inside a transaction with `SELECT ... FOR UPDATE`.
- Every create, generate, export, cancel, adjust, override, approval and settlement is in the audit log.
- Exports include codes, so `voucher.export` is its own permission and every download is logged.

---

## 8. Money, tax and accounting (kept as settings)

| Event | Default treatment in reports | Setting |
| :--- | :--- | :--- |
| Discount voucher used | Discount (lowers sales and VAT base), like promotions today | — |
| Gift voucher sold / prepaid batch paid | **Prepaid funds received**, not sales | When VAT applies to stored value: *at redemption* (default) or *at sale*. To be confirmed with the restaurant's tax adviser |
| Stored-value voucher used | Sale is recorded normally; the voucher is a **payment method**; prepaid liability goes down | — |
| Postpaid corporate voucher used | Sale recorded normally; **receivable from the company** goes up | Bill at amount actually used (default) or face value |
| Voucher expires unused | Stays a liability until the restaurant decides | *Unused prepaid value*: keep as liability / refund to company / release to income on review |
| Refund of an order paid by voucher | Balance (or the use) goes back to the voucher | Allowed after expiry? (default no: goes to a manager) |

Reports always show these as separate figures: **face value issued**,
**amount redeemed**, **discounts granted**, **prepaid funds received**,
**outstanding liability**, **receivable from companies**.

---

## 9. Implementation stages

Each stage is one or more commits, has its own tests, and leaves the app
working. Every stage gets a test section in `docs/acceptance/vouchers.md`
with PowerShell steps and expected results.

| # | Stage | Depends on decisions | Main files |
| :-: | :--- | :-: | :--- |
| 1 | **Voucher foundation**: `voucher-core` package (codes, scan parsing, checks, redemption maths, offline decision) with unit tests | none | `packages/voucher-core` |
| 2 | **Entitlements**: tables, `EntitlementService`, `@RequiresFeature`, platform pages, till snapshot | 3 | `api/src/entitlements`, `web/.../Platform` |
| 3 | **Voucher database + single vouchers** (campaigns, vouchers, ledger, permissions, ACCOUNTANT role) | 4 | `api/src/vouchers`, migration |
| 4 | **Discount vouchers** through the promotion engine (+ first-visit rule) | — | `promotion-core`, `promotions` |
| 5 | **Gift / stored-value vouchers**: balance, partial use, ledger, refund reversal | 4 | `vouchers`, `voucher-core` |
| 6 | **Bulk generation and campaigns**: BullMQ job, CSV, QR/barcode, print sheet, bulk cancel | — | `vouchers`, `web/.../Vouchers` |
| 7 | **Corporate accounts and agreements** | 2 | `api/src/corporate` |
| 8 | **Employee allocation and monthly allowance** | 2 | `corporate` |
| 9 | **Till redemption** (`VOUCHER` tender, Pay dialog, online reserve) | — | `apps/pos` |
| 10 | **Offline voucher sync and conflicts** | 1 | `apps/pos`, `sync` |
| 11 | **Add-on requests and activation** | 3 | `entitlements`, `web/.../Billing` |
| 12 | **Reports and settlements** | 2, 4 | `vouchers`, `corporate` |
| 13 | **Hardening**: rate limits, full cloud → till → report e2e test, 1024×768 till smoke test, docs | — | tests, docs |

## 10. Decisions the owner must make

1. **Offline single use** (section 6): is `LIMITED` with a per-campaign limit the right default, and should gift vouchers be `ONLINE_ONLY`?
2. **Corporate settlement** (section 8): bill postpaid companies on the amount used or the face value; what happens to unused prepaid value at expiry; monthly allowance left unused at month end: lost or carried over?
3. **Package mapping** (section 5.4): Starter = Basic, Business = Professional, Chain = Enterprise, existing promotions stay on every plan; add-on prices.
4. **Free vs paid vouchers** (section 3.1): free vouchers act as discounts, sold or company-paid vouchers act as payments. Selling gift vouchers on the till comes later; until then they are issued and paid for in the Cloud.

## 11. Final report (December 2026)

All stages are built on branch `feat/vouchers-corporate`. The stage numbers
in the build differ a little from the plan in section 9: discount and gift
vouchers were built together, and add-on requests came before the voucher
tables.

### Decisions applied

1. The offline default is **Limited** with a per-campaign amount. Paid gift vouchers default to **Online only** and can never be set to trust the till.
2. Postpaid companies are billed on the **amount used**. Face value is a per-agreement setting.
3. Expired prepaid value **stays owed** to the company until the restaurant decides.
4. Unused monthly allowance **ends with the month**. Carry-over is a setting.
5. Starter = Basic (no vouchers), Business = Professional, Chain = Enterprise. Promotions, coupons and loyalty are not gated. Add-on prices come later.
6. Gift vouchers can be sold on the till, online only (the Cloud makes the code). The campaign must allow it, and only paid gift vouchers qualify.

### Commits

| Commit | What |
| --- | --- |
| `119149d` | `packages/voucher-core`: codes, scanning, checks, offline rules, conflicts (26 tests) |
| `2c4b778` | Feature entitlements, add-on requests and approval |
| `46a26be` | Voucher and corporate schema, permissions, campaigns and issuing |
| `7b37f9a` | Redemption on the till (API), settling synced orders, offline conflicts, refunds |
| `9a17d10` | Corporate companies, agreements, prepaid money, allowances, statements |
| `3af13fd` | Till: Voucher tab on the Pay screen, offline cache, manager override, plan features at check-in |
| `156e3df` | Cloud pages: campaigns, print sheet with QR and barcode, voucher uses, corporate |
| `d8f2da5` | Voucher reports |
| `fc26313` | Role matrix and tenant isolation tests; reports count value turned into loyalty points |
| `335bedc` | Accountant can open companies and agreements and check their money rules |
| `aaea5be` | Cloud page for role permissions; role changes are audited; new permission `voucher.sell` |
| `2a95139` | Gift voucher sales on the till, Cloud side: sell and take-back routes, campaign setting, report lines |
| `feat(pos): sell gift vouchers on the till` | Gift voucher sales on the till, till side: screen, slip, shift cash, retry and cancel |

Migrations: API `1797200000000-AddFeatureEntitlements` and
`1797210000000-AddVouchersAndCorporate`, `1797220000000-AddVoucherTillSales`;
till migrations 11 `vouchers` and 12 `voucher-sales`.
Migrations `17973xxxxxxxx` belong to the loyalty and modules work that
shares this branch.

### Tests (last run 13 December 2026)

| Suite | Result |
| --- | --- |
| `voucher-core` unit | 26 passed |
| `entitlements.e2e-spec.ts` + `tenancy.e2e-spec.ts` | 11 passed |
| `vouchers.e2e-spec.ts` | 16 passed (adds selling on the till) |
| `corporate.e2e-spec.ts` | 9 passed |
| `voucher-roles.e2e-spec.ts` | 11 passed (5 roles × every route, isolation, role page rules) |
| `platform` e2e | 9 passed after the `/terminals/me` change |
| Till (`apps/pos`, vitest) | 113 passed, including `vouchers.spec.ts` (6) and `voucher-sales.spec.ts` (4) |
| Web typecheck and lint (voucher and corporate pages) | clean |

### Security notes

- Every table has `tenantId`, and every query filters on it. A till only ever sees its own restaurant's vouchers.
- The till cache holds HMAC hashes of codes, keyed per restaurant, not the codes. The print API never returns the stored hash.
- Receipts and audit lines show only the last 4 characters of a code.
- CSV exports defuse spreadsheet formulas and are written to the audit log.
- Holds (reserve) and sync use idempotency keys, so sending twice never spends twice.
- Manager overrides need the manager's own PIN and a reason, and they are audited.

### Not done yet, and known limits

- Add-on prices and payment.
- A gift voucher sold on the till cannot be reprinted from the till (the till keeps only the last 4 characters); a manager reprints it from Cloud.
- Taking back a till sale works only in the same shift; older ones are cancelled by a manager in Cloud.
- No end-to-end browser test (Playwright) of the new pages, and no 1024×768 till smoke test on real hardware.
- The report adds up corporate figures one agreement at a time. That is fine for hundreds of agreements, not for many thousands.
- Nothing here is an approved tax document. How vouchers and prepaid money are taxed and booked stays with the restaurant's accountant.
