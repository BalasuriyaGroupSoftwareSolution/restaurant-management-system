# Customer intelligence and smart promotions: gap report and plan

Stage 1 of the customer and promotions work (11 December 2026).
It says what existed then, what was missing, and how the rest would be built.

> **Status, 13 December 2026: stages 2 to 12 are built** on branch
> `feat/customer-intelligence` (not merged yet). Owner decisions: no gender
> field; automatic promotions pause after 24 hours without the cloud (using
> points pauses too), sales and manual discounts keep working.
> User guide: [`customers-and-promotions-guide.md`](customers-and-promotions-guide.md).
> API: [`apps/api/docs/customers-and-promotions.md`](../apps/api/docs/customers-and-promotions.md).
> Tests and results: [`acceptance/customers-and-promotions.md`](acceptance/customers-and-promotions.md).
>
> Differences from this plan: one acceptance file for all stages instead of
> one per stage; `customer.export` was not added (no export yet); suggestions
> show estimated cost only, not profit impact.

## 1. What DineFlow is today (the parts that matter here)

| Area | Where | How it works |
| :--- | :--- | :--- |
| Cloud API | `apps/api` | NestJS + TypeORM + PostgreSQL. Every tenant table extends `TenantOwnedEntity` (`tenantId`). Short string ids. Money is `bigint` minor units (`moneyTransformer`). Hand-written migrations in `src/database/migrations`. |
| Staff access | `tenancy/context`, `shared-types/tenancy.ts` | Roles OWNER > ADMIN > MANAGER > CASHIER > WAITER > KITCHEN. `Permission` strings (synced to tills, so only add, never rename). `assertBranchAccess` for branch-limited staff. Max discount % per role, manager PIN above it. |
| Back office | `apps/web` | React + Vite + SCSS. Pages under `Components/Portal/*` (Menu, Orders, Reports, Stock, Staff, Tills, Tax documents). |
| Till | `apps/pos` | Electron + SQLite (encrypted). Works offline. Every order change is one transaction: change, recalculate with the tax engine, bump version, write to the `outbox`. |
| Sync | `api/src/sync`, `pos/main/cloud` | Till sends the whole order (`PosOrder` JSON) with each change. Cloud keeps the highest version in `sales_order.snapshot` (jsonb). Idempotency key per event in `sync_event`. Menu comes down with a cursor (`/sync/pull`). |
| Tax | `packages/tax-core`, `tax-country-lk` | One `calculateOrder()` used by till and cloud. Takes line discounts and one order discount, works out VAT per line. Cloud re-checks every till order (`taxCheck`). |
| Reports | `api/src/back-office/reports.service.ts` | Sales by day, channel, hour and item, read from `sales_order` snapshots. PAID = sale, REFUNDED = refund. |
| Background jobs | `api/src/scheduler` | BullMQ repeatable jobs. |

Important facts for this work:

- **There is no order-line table in the cloud.** Lines live inside
  `sales_order.snapshot`. Customer and promotion analytics will read the
  snapshots and keep summary tables, like the sales report does.
- **Orders do not store a customer id.** They store `customerName` and
  `customerPhone` as text.
- **Refunds are whole-order only** (`order-service.ts`, `refund()`). There is
  no partial refund yet, so reversing a promotion means reversing all of it.
- **There is no audit log in the cloud.** The till has `audit_log` in SQLite.
- Baseline tests today: tax-core 9, validation 8, tax-country-lk 23, API 186,
  POS 79, all passing. One POS test (`outbox-push.spec.ts`, back-off timing)
  failed once when every package ran together and passed when run alone. It
  is a timing-sensitive test, not caused by this work.

## 2. Feature-gap analysis

**EXISTING** = built and working. **PARTIAL** = there, but needs more.
**MISSING** = must be built.

### Customers (Part 2)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Customer table, tenant isolated | EXISTING | `customer` (`tenancy/entities/customer.entity.ts`), unique (`tenantId`, `phoneNormalized`). |
| Phone normalising (LK) and duplicate stop | EXISTING | `normalizeCustomerPhone` in `shared-types/customers.ts`. Same rule on till and cloud. |
| Name, phone, address | EXISTING | Address is "delivery address" only. |
| Customer code (human readable) | MISSING | Today only the internal id. |
| Alt phone, email, birthday, notes, status, consent, preferred channel | MISSING | |
| Gender | MISSING | Recommend **not** collecting it (see questions). |
| Soft delete / deactivate, retention | MISSING | |
| Back office customer list, search, edit | MISSING | Customers can only be made on a till today. |
| Customer dashboard (totals, new, active, VIP, repeat, retention) | MISSING | |
| Customer profile with purchase history | MISSING | Needs orders linked to a customer id. |
| Permissions for customer data | MISSING | No `customer.*` permissions yet. |
| Cloud audit log | MISSING | |

### Customer at the till (Part 3)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Anonymous (walk-in) sale | EXISTING | Default. Customer is optional. |
| Phone lookup, offline | EXISTING | `CustomerDirectory.search()` on the local `customer_cache`. |
| Add new customer without leaving the order | EXISTING | In "Customer / details". Saved locally, sent to the cloud later. |
| Sync customers between tills | EXISTING | `GET/POST /sync/customers`. Full download each time (fine for hundreds, slow for tens of thousands). |
| Order linked to customer **id** | MISSING | Only name/phone text is kept on the order. |
| Customer summary and offers on the till | MISSING | |
| Respect staff permission for viewing customers on the till | MISSING | |
| Incremental customer sync (cursor) | PARTIAL | Works, but downloads every customer each time. |
| Offline-created customer conflict rules | PARTIAL | Last writer wins on name/address. Fine, but needs a rule for status (a customer deactivated in the cloud must not come back from a till). |

### Customer intelligence (Part 4)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Sales by item, hour, day | PARTIAL | Exists for the whole restaurant, not per customer. |
| Per-customer stats (spend, visits, favourites, times) | MISSING | |
| Segments and rules | MISSING | |
| Recommendations with approval | MISSING | |

### Promotions (Parts 5, 6, 7)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Manual line discount and order discount | EXISTING | With role limit and manager PIN, audited on the till. |
| Tax engine that takes discounts | EXISTING | `calculateOrder` spreads discounts and works out VAT on the discounted amount. The promotion engine will feed it. |
| Promotion tables, types, rules | MISSING | |
| Promotion engine (deterministic, shared) | MISSING | |
| Automatic apply on the till, free items | MISSING | |
| Cloud re-check of till promotions | MISSING | Will work like `taxCheck`. |
| Redemption records, limits, budget | MISSING | |
| Product "available" flag per branch | EXISTING | `branch_product.available`. Used for "stock rules". Real stock levels exist (`stock.service.ts`) but tills do not see them. |
| Promotion analytics | MISSING | |

### Loyalty and coupons (Part 8)

All **MISSING**. Nothing exists for points, tiers or coupon codes.

### Offline (Part 10)

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Offline sales, outbox, no duplicates | EXISTING | Idempotency keys, version numbers. |
| Offline customer lookup and create | EXISTING | |
| Cached menu with cursor | EXISTING | Promotions will travel the same way. |
| Cached promotions with a clear expiry | MISSING | |
| Offline redemptions and loyalty events | MISSING | Will ride inside the order snapshot, so they can never be lost separately. |

## 3. Design (how the new parts fit)

### 3.1 One promotion engine, two places

A new package **`packages/promotion-core`**, built like `tax-core`: pure
TypeScript, no database, no clock (time is an input), integer money only.

```
order lines + customer + segments + promotions + "now" (branch time zone)
        |
  promotion-core.evaluate()  ->  line discounts, order discount, reward lines,
        |                        and an explanation for each promotion
        v
  tax-core.calculateOrder()  ->  net, VAT, total (unchanged engine)
```

- The till runs it on every order change (item added, quantity changed, item
  removed, customer set or changed), inside the same `write()` transaction
  that already recalculates tax.
- The cloud runs the same code on every synced order and sets a
  `promoCheck` flag (OK / MISMATCH / NOT_CHECKED), exactly like `taxCheck`.
  A sale is never refused, because the till may have sold it offline, but a
  mismatch shows up for a manager and is not counted as a valid redemption.
- Same inputs always give the same result: promotions are sorted by priority,
  then id; lines by position. No randomness, no `Date.now()` inside.
- **Tax stays the source of truth.** Promotions only produce
  `lineDiscountMinor` and `orderDiscount`, which the tax engine already
  accepts. VAT is charged on the price after the discount. A free item is a
  normal line at its menu price with a 100% line discount, so the receipt
  shows the original price, the discount and LKR 0.00. Please confirm with
  your tax adviser that BOGO and "free item with purchase" are treated as a
  discount for Sri Lanka VAT (that is how we will build it).
- Manual discounts stay as they are. A stacking setting says whether manual
  discounts may be added on top of an automatic promotion.

### 3.2 Promotion model

One `promotion` table with typed rule columns, plus child tables, rather than
18 separate tables. The 18 types are combinations of:

- **Condition**: products, categories, quantity, minimum order, customer,
  segment, first purchase, loyalty member, coupon code, days, times, branches,
  date range.
- **Reward**: percent off, amount off, fixed promo price (combo), free item(s),
  Y at a discounted price.
- **Limits**: max redemptions, per customer, budget, priority, stacking
  policy (combine, exclusive, best-only, one per product, customer first).
- **Workflow**: DRAFT -> PENDING_APPROVAL -> APPROVED/ACTIVE -> PAUSED ->
  ENDED. Only a role with `promotion.approve` can activate.

Tables: `promotion`, `promotion_target` (products/categories, condition or
reward side), `promotion_branch`, `promotion_customer` (specific customers),
`promotion_segment`, `promotion_redemption`, `coupon`, `coupon_redemption`.

### 3.3 Orders keep what was applied

`PosOrder` gets three optional fields (older tills simply do not send them):

- `customerId`
- `appliedPromotions[]`: promotion id, version, name, rule text, lines it
  touched, discount on each line, free lines added, coupon code.
- `loyalty`: points earned and redeemed, with their own ids.

The cloud also gets a `customerId` column on `sales_order` (indexed) for fast
customer history. Because these ride inside the order event, a redemption can
never be lost or sent twice: the order's idempotency key and version already
protect it.

### 3.4 Offline rules for promotions (the safety rules)

1. Promotions come down with the menu pull, with their start/end date, times,
   days and a `version`.
2. The till applies a promotion only inside its own date and time window,
   using the branch time zone. So an expired promotion is never applied, even
   with an old cache.
3. A cached promotion set is trusted for **24 hours** after the last
   successful pull (proposed, can be changed per tenant). After that, the till
   stops applying automatic promotions and shows "Promotions paused, till is
   offline". Selling continues; manual discounts still work.
4. Total redemption limits and budgets cannot be enforced exactly when tills
   are offline. The till counts its own redemptions and stops at the limit it
   knows about; the cloud is the final count and flags any over-redemption.
   Per-customer limits use the customer's redemption count from the last sync
   plus local ones.
5. Coupons that are single-use need the cloud: offline, a single-use coupon
   is accepted only once per till and flagged if another till also used it.

### 3.5 Customer intelligence

- `customer_stats` (one row per customer): visits, total spend, average,
  first/last purchase, favourite products and categories (top 5), usual
  hour and weekday, refunds. Rebuilt for a customer whenever one of their
  orders syncs (`afterOrderSynced`, same hook stock uses), and fully rebuilt
  each night by a BullMQ job. Only PAID orders count. VOIDED, REFUNDED and
  unpaid (OPEN, SENT_TO_KITCHEN) orders never count.
- `customer_segment` with rules a manager edits (for example "VIP: spend
  >= LKR 50,000 in 90 days"). Membership is recalculated, never fixed by hand.
  Built-in starting segments: New, Regular, Loyal, VIP, High spending,
  Inactive, At risk, Discount-oriented, Product-specific.
- Recommendations are plain rules with a written reason ("Bought Chicken
  Fried Rice 9 times in 60 days"). They need a minimum amount of data (for
  example 3 paid orders) or none is made. No "redemption probability" is shown
  until there is real redemption history to measure it. Each one is PENDING
  until a manager approves it, which creates a customer-specific promotion.
- Estimated cost = the discount the customer would get on their usual order.
  Profit impact is shown only as "estimated", using product cost where the
  product has a recipe cost; otherwise it says "no cost data".

### 3.6 Loyalty and coupons

- Off by default per tenant. Settings: points per LKR spent, value of a point,
  tiers by spend.
- `loyalty_account` and `loyalty_transaction` (EARN, REDEEM, REVERSE,
  ADJUST). Each transaction has a unique key from the order (order id + kind),
  so processing an order twice can never give points twice. Points are earned
  only when the paid order reaches the cloud, and reversed on refund.
- Redeeming points at the till is a discount that goes through the tax engine
  like any other.

### 3.7 Security and privacy

- New permissions (added, never renamed, as the sync contract says):
  `customer.view`, `customer.manage`, `customer.export`,
  `promotion.manage`, `promotion.approve`, `loyalty.manage`.
  Cashiers keep phone lookup on the till but do not see spend history unless
  given `customer.view`.
- Cloud `audit_log` table for customer edits, promotion approvals, loyalty
  adjustments and overrides.
- Marketing consent with the date it was given and by whom. Nothing in this
  project sends messages yet; when it does, it will only use consenting
  customers.
- Deactivate (soft delete) instead of delete; an "erase personal data" action
  for customer requests, which keeps the sales but removes name and phone.
- Every query is filtered by `tenantId` from the signed-in staff or the till's
  credentials, never from the request body. Tenant isolation e2e tests.

## 4. Plan by stage

Each stage ends with tests, an acceptance note in `docs/acceptance`, a check
of the till at 1024x768, and a short report to you. Nothing is pushed without
your OK.

| Stage | What | Main changes |
| :--- | :--- | :--- |
| 2 | Customer database and APIs | Extend `customer` (code, email, alt phone, birthday, notes, status, consent, channel, soft delete). `customerId` on orders and `sales_order`. Back office customer API with search, filter, sort, pages. New permissions. Cloud audit log. |
| 3 | Customer pages in the back office | Customers menu: dashboard, list, profile with purchase history, edit, deactivate. |
| 4 | Customer on the till | Link the order to the customer id, customer summary card, permission check, incremental customer sync. |
| 5 | Promotion tables and pages | Promotion API, create/edit form with preview, approval flow, list. |
| 6 | Promotion engine | `packages/promotion-core` with tests for every example (A-F) and every type, stacking, limits, determinism. |
| 7 | Automatic promotions on the till | Run engine on each change, free lines, explanation panel, receipt lines, cloud `promoCheck`, redemptions table. |
| 8 | Customer stats and segments | `customer_stats`, segment rules, nightly job, customer analytics page. |
| 9 | Recommendations | Rule-based recommendations with approval. |
| 10 | Loyalty and coupons | Accounts, points, tiers, coupons, reports. |
| 11 | Offline hardening | Promotion cache expiry, offline coupon rules, conflict tests, smoke test offline. |
| 12 | Full testing and docs | E2E across till and cloud, security tests, API docs, user guide, final report. |

This is a large piece of work (several weeks of normal development). I will
build it in this order and report after each stage, so you can stop or change
direction at any point.

## 5. Questions for the owner

1. **Go ahead** with this plan, starting Stage 2?
2. **Gender**: leave it out? It is not needed for any feature here, and
   collecting less personal data is safer. Birthday stays optional (useful
   for birthday offers).
3. **Offline promotions**: stop automatic promotions after **24 hours**
   without reaching the cloud? (Sales still work.)
