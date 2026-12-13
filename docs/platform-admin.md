# Stage 13: the platform level (Balasuriya Group admin and subscriptions)

DineFlow Cloud has three levels. Stage 13 adds the top one.

| Level | Who | What they see |
| --- | --- | --- |
| **Platform** (new) | Balasuriya Group staff (platform admins) | Every restaurant, its plan, status, tills and log |
| Tenant | A restaurant's OWNER and ADMIN | Their own restaurant, and its **Billing** page (new) |
| Branch, till | MANAGER, CASHIER, WAITER, KITCHEN | Their own branch |

Platform admins are **not** restaurant staff. A platform admin gets no restaurant role, and no restaurant
role can reach the Platform area.

## What was decided (10 Dec 2026)

| Question | Answer | Where it is set |
| --- | --- | --- |
| How do new restaurants join? | Self sign-up, on a **14-day free trial** of the Business plan | `PLATFORM_SIGNUP_MODE=trial`, `PLATFORM_TRIAL_DAYS`, `PLATFORM_TRIAL_PLAN` |
| Plans and prices | Starter, Business, Chain. The prices are **placeholders**: set the real ones in **Platform > Plans** before selling | Database table `plan` |
| Grace period | **7 days** after an unpaid trial or month, then suspended | `PLATFORM_GRACE_DAYS` |
| Taking payment | Bank transfer or cheque, **recorded by hand** in the Platform area. Online card payments are a later stage | |
| Balasuriya Group's own invoice | Issued from your accounting system; its number is typed in when the payment is recorded. It never goes through the restaurants' tax engine or RAMIS code | `subscription_payment.vendorInvoiceNo` |

To switch to invitation only later, set `PLATFORM_SIGNUP_MODE=invite` and restart the API. Then only
Balasuriya Group can create restaurants (**Platform > Restaurants > New restaurant**).

## The rules the code follows

1. **Never stop a till in the middle of service.** A suspended restaurant's tills keep selling and
   saving. They can still check in, but their uploads are refused with "Sales stay saved on this till".
   When the restaurant is reactivated, they upload everything, with no duplicates.
2. **Never delete data for non-payment.** Suspended and cancelled restaurants keep all their data.
3. **Limits block new things, not old ones.** On a 2-till plan the 3rd **Add till** is refused, but no
   till that already works is stopped, even after moving to a smaller plan.
4. **Every change is logged** with who, when and why (table `subscription_event`). The daily check
   shows as "Daily check".

## How a subscription moves

```
 sign-up ──> TRIAL ──(trial ends, not paid)──> PAST_DUE ──(7 days)──> SUSPENDED
               │                                  │                     │
               └──(payment recorded)──> ACTIVE <──┴──(payment recorded)─┘
                                          │
                                          └──(paid month ends, not paid)──> PAST_DUE
 Any status ──(Balasuriya Group: Suspend / Cancel)──> SUSPENDED / CANCELLED ──(Reactivate)──> back
```

- **TRIAL, ACTIVE, PAST_DUE**: everything works. PAST_DUE shows a red banner with the date it will be suspended.
- **SUSPENDED, CANCELLED**: the back office answers "This restaurant is suspended" on every page except
  **Billing**; tills sell offline but do not upload; no new till can be paired.
- The **daily check** runs at 00:30 Sri Lanka time (scheduler job `subscription-daily-check-job`). It
  also emails the owner 3 days before a trial or paid month ends, and on each change.
- **Reactivate** goes back to TRIAL or ACTIVE if the dates still allow it, otherwise to PAST_DUE with a
  fresh 7-day grace, so the owner has time to pay.
- **Record payment** extends the paid period from where the last one ended (or from the end of the
  trial), by the number of months (or years) paid.

## What was added, file by file

| Part | Files |
| --- | --- |
| Shared types (statuses, roles) | `packages/shared-types/src/platform.ts` |
| Tables | `apps/api/src/platform/entities/` (`platform_admin`, `plan`, `subscription`, `subscription_event`, `subscription_payment`) and migration `1796879354084-AddPlatformSubscriptions.ts` (also adds the 3 plans and gives every existing restaurant a 14-day trial) |
| The rules (no database) | `apps/api/src/platform/lifecycle.ts` and its tests `lifecycle.spec.ts` |
| Settings | `apps/api/src/platform/platform-settings.ts` (reads the `PLATFORM_*` lines of `.env`) |
| Writing a change + log + tenant status in one transaction | `apps/api/src/platform/subscription-writer.ts` |
| Platform API (`/platform/...`) | `platform.controller.ts`, `platform-admin.guard.ts`, `subscription.service.ts`, `platform-query.service.ts`, `plans-admins.service.ts` |
| Daily check and emails | `lifecycle.service.ts`, `platform-notifier.service.ts`, `apps/api/src/scheduler/*` |
| Owner's Billing API (`/billing`) | `billing.controller.ts`, `billing.service.ts` |
| Limits | `apps/api/src/platform/plan-limits.service.ts`, called from `branch.service.ts` and `terminal.service.ts` |
| Suspended tills keep selling | `tenancy/terminals/device-auth.guard.ts` (`@DeviceWrite()` refuses only uploads, with 403), `terminal.service.ts` |
| Sign-up starts a trial, or is refused in invite mode | `tenancy/tenants/tenant.service.ts` |
| First platform admin from the command line | `apps/api/src/platform/cli/grant-platform-admin.ts` (`pnpm --filter @dineflow/api platform:admin`) |
| Website | `apps/web/src/Components/Portal/Platform/` (Restaurants, one restaurant, Plans, Platform admins), `Billing/BillingPage.tsx`, `Billing/SubscriptionBanner.tsx`, sidebar in `Layout/PortalLayout.tsx` |
| Tests | `apps/api/test/platform.e2e-spec.ts` (8 end-to-end tests) |

## Step by step on a developer PC

### Step 1. Get the branch

**What:** switch to the Stage 13 branch and install. **Why:** the new code and migration live there.

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git checkout feat/s13-platform-admin
pnpm install
pnpm --filter @dineflow/shared-types build
```

**Expected:** no errors. (No new npm packages were added.)

### Step 2. Add the settings

**What:** copy the new `PLATFORM_*` lines from `apps\api\example.dev.env` to the end of your
`apps\api\.env`. **Why:** they choose trial or invite mode and the bank details owners see. They all have
defaults, so this step can wait, but the Billing page shows "contact Balasuriya Group" without
`PLATFORM_PAYMENT_INSTRUCTIONS`.

### Step 3. Start the API (the migration runs by itself)

```powershell
pnpm dev:api
```

**Expected:** the log shows `ran AddPlatformSubscriptions1796879354084`, then
`Subscription daily check job scheduled successfully.` and `Application started on port 4010`.
Every restaurant already in your database is now on a 14-day Business trial.

### Step 4. Make yourself the first platform admin

**What:** one command, once per database. **Why:** nobody is a platform admin yet, and the website can
only add more admins once one exists. Use an account that can already sign in (for example the seed user).

```powershell
pnpm --filter @dineflow/api platform:admin dineflow.admin@balasuriya-software.com SUPER
```

**Expected:** `... is now a SUPER platform admin.` Reload the website: the sidebar has a **Balasuriya
Group** section with **Restaurants**, **Platform admins** and **Plans**.

Use `SUPPORT` instead of `SUPER` for staff who should only look.

### Step 5. Set the real prices

**Platform > Plans > Edit** on each plan. Prices are typed in rupees (12900 = LKR 12,900.00).
Empty "Max branches" or "Max tills" means no limit.

### Step 6. Try it

Follow the manual tests B1 to B8 in [`acceptance/stage-13.md`](acceptance/stage-13.md).

### Step 7. Run the tests

```powershell
pnpm test; pnpm typecheck; pnpm lint
$env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
```

**Expected:** all pass except the 4 Stage 10 tax-document tests described in the acceptance file (they
were already failing before Stage 13 because they use a fixed date).

## Common problems

| You see | Why | Do this |
| --- | --- | --- |
| `No DineFlow account uses ...` | The person has not signed up yet | Sign up on the website (and confirm the email, or use the seed user), then run it again |
| No **Balasuriya Group** section in the sidebar | You are not a platform admin, or the page was open before step 4 | Run step 4, then reload the page |
| `Only a SUPER platform admin can do this` | You are SUPPORT | Ask a SUPER admin, or change your role in **Platform admins** |
| `Your Starter plan allows 2 tills` | The plan limit | Disable an unused till, or change the plan in **Platform > Restaurants > (restaurant) > Change plan** |
| `New restaurants are set up by Balasuriya Group` | `PLATFORM_SIGNUP_MODE=invite` | Create it in **Platform > Restaurants > New restaurant** |
| A till says "Sales stay saved on this till" | The restaurant is suspended | Record the payment or **Reactivate**; the till uploads on its next try |
| API stops at start with `PLATFORM_GRACE_DAYS must be a whole number...` | A typo in `.env` | Fix the value (0 to 365) |
| `relation "subscription" does not exist` | The migration did not run | Check the API log at start-up; run `pnpm --filter @dineflow/api migration:run` |

## Added alongside Stage 13 (Platform operations)

- **Customer subscription invoices & printable receipts:** **Platform > Restaurants > (restaurant)** can issue open invoices (emailed to the owner) and void them; recording a payment settles an open invoice or creates a paid receipt. Both Platform and **Billing** provide a **View / Print** invoice dialog.
- **Till auto-update:** **Platform > POS updates** publishes Windows POS installer releases (`/pos-updates/latest` and `latest.yml`) and shows every till's installed version. Releases go out in steps (0/10/25/50/100% of tills). Tills download and verify them on check-in and install them by themselves when free; managers can postpone up to 3 days or install at once. See [pos-auto-update.md](pos-auto-update.md).
- **Automated cloud database & document backups:** `BackupService` runs daily at 01:00 Sri Lanka time (`BACKUP_ENABLED=true`), uploads gzipped `pg_dump` and tax-document archives to S3/Garage, prunes archives older than `BACKUP_RETENTION_DAYS`, and exposes history/downloads/manual trigger in **Platform > Backups**.

## Later stages

- Online card payments (a payment gateway and its webhook): a later stage.
- Turning plan features (for example stock or tax invoices) on and off per plan: the feature list is shown
  to customers but not enforced. Limits on branches and tills are enforced.
