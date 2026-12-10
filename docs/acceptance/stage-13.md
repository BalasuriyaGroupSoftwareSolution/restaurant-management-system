# Stage 13 acceptance tests: platform admin, plans and subscriptions

## What Stage 13 added

The guide for developers is [`docs/platform-admin.md`](../platform-admin.md).

- **Platform area** for Balasuriya Group staff (`/platform` on the website, `/platform/...` on the API):
  every restaurant with plan, status, branches, tills and last upload; one restaurant's setup, payments
  and log; suspend, reactivate, cancel, change plan, record a payment; plans; platform admins.
  SUPPORT admins can look; SUPER admins can change things. No route shows or changes sales or tax documents.
- **Plans and subscriptions**: Starter, Business, Chain (placeholder LKR prices), with branch and till
  limits. Statuses TRIAL, ACTIVE, PAST_DUE, SUSPENDED, CANCELLED, each change logged with who and why.
- **Self sign-up starts a 14-day Business trial** (or is refused with `PLATFORM_SIGNUP_MODE=invite`).
- **Daily check** at 00:30 Sri Lanka time: unpaid trial or month -> PAST_DUE -> SUSPENDED after 7 days;
  emails the owner 3 days before and at each change.
- **Billing page** for the owner (works while suspended) and a warning banner on every back-office page.
- **Suspended tills keep selling**: they can check in, uploads get 403 and wait. Before Stage 13 a
  suspended restaurant's tills got 401, which made the POS lock itself as "disabled".

## A. Automated tests

```powershell
pnpm test; pnpm typecheck; pnpm lint
$env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | All earlier unit, e2e and POS tests pass (see the note below) |
| A2 | Rules | `lifecycle.spec.ts`: month ends, trial and paid period to PAST_DUE, suspend only after grace, never touches SUSPENDED/CANCELLED, reactivation, payment periods, one reminder per date |
| A3 | Settings | `platform-settings.spec.ts`: defaults trial/14/7/BUSINESS/3; invite mode; nonsense refused |
| A4 | Trial on sign-up | e2e: new restaurant is TRIAL on Business for 14 days, logged with the owner as actor |
| A5 | Only platform admins | e2e: an owner gets 403 on `/platform`; SUPPORT can list but gets 403 on suspend |
| A6 | Limits | e2e: on Starter the 3rd till and the 2nd branch are refused with "Your Starter plan allows..."; the paired till still uploads |
| A7 | Suspend and reactivate | e2e: suspended = website 403 except `/billing`; till check-in 200; upload 403 "Sales stay saved on this till"; pairing 403. After reactivation the saved sales upload once, and sending them again gives DUPLICATE |
| A8 | Payment | e2e: the paid month starts at the trial end; status ACTIVE; payment shown on Billing with the bank reference and our invoice number |
| A9 | Daily check | e2e: ACTIVE -> PAST_DUE (still works) -> SUSPENDED after 7 days, logged as "Daily check"; running twice changes nothing; a new payment brings it back |
| A10 | Invite mode | e2e: `POST /tenants` 403; Platform creates the restaurant for an existing account (email case ignored); unknown email 400 |
| A11 | Plans and admins | e2e: SUPER edits a plan, SUPPORT cannot; a SUPER admin cannot remove themselves |
| A12 | Migration | On a database with restaurants: every restaurant gets a subscription (suspended ones stay suspended), 3 plans exist; `migration:revert` and run again work; `migration:generate` finds no differences |

**Note on A1:** 4 tests in `tax-documents.e2e-spec.ts` (Stage 10) fail on `feat/ui-2-cloud-restyle` too,
before any Stage 13 change. They build orders dated 4 Dec 2026, so from about 9 Dec the 28-day invoice
warning level changes from OK to WARN and the following tests fail in turn. They need a fixed clock;
this was not changed in Stage 13.

Results in the sandbox on 10 Dec 2026: API unit 159/159, API e2e 35/39 (the 4 above), POS 65/65,
typecheck and lint clean (existing warnings only), web build OK.

## B. Manual tests

Start the API and website (`pnpm dev:api`, `pnpm dev:web`) and make yourself SUPER (guide step 4).

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Platform menu | Reload the website as the platform admin, then as an ordinary owner | The admin sees **Balasuriya Group > Restaurants, Platform admins, Plans**; the owner does not, and `/platform` shows an error for them |
| B2 | Restaurants list | **Restaurants** | Every restaurant with owner email, plan, status badge, next date, branches, tills |
| B3 | Prices | **Plans > Edit** Starter, change the monthly price, Save | New price shown; the restaurant page shows it as the expected amount |
| B4 | Limit | Move a test restaurant to Starter (**Change plan**, reason "test"); as its owner, add a 3rd till | "Your Starter plan allows 2 tills..."; the existing tills keep working |
| B5 | Suspend with a till running | Pair a POS to the test restaurant, sell; **Suspend** with a reason; sell 2 more orders on the till | Website shows "This restaurant is suspended" except **Billing** (red message); the till keeps selling and its orders wait to upload; the till is NOT shown as "This till has been disabled" |
| B6 | Reactivate | **Reactivate** with a reason | Within a minute the till uploads the 2 orders; they appear once in **Orders** |
| B7 | Payment | **Record a payment**: amount, months 1, bank reference, our invoice number | Status Active, "Paid up to" one month later; the owner's **Billing** page lists the payment |
| B8 | Overdue banner | In a test database only: `UPDATE subscription SET "currentPeriodEnd" = now() - interval '1 day' WHERE "tenantId" = '<id>';` then **Restaurants > Run daily check now** (or wait for 00:30) | The restaurant is "Payment overdue"; its owner sees the red banner with the date it will be suspended; the log shows "Daily check" |

## C. Results

| Developer | Date | A1-A12 | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | |
