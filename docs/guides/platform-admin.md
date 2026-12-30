# Platform admin: restaurants, plans and subscriptions

For Balasuriya Group staff. DineFlow has three levels:

| Level | Who | What they see |
| --- | --- | --- |
| **Platform** | Balasuriya Group staff (platform admins) | Every restaurant, its plan, status, tills and log |
| Tenant | A restaurant's OWNER and ADMIN | Their own restaurant, and its **Billing** page |
| Branch, till | MANAGER, CASHIER, WAITER, KITCHEN | Their own branch |

Platform admins are **not** restaurant staff. A platform admin gets no restaurant role, and no restaurant
role can reach the Platform area.

## How it is set

| Question | Answer | Where it is set |
| --- | --- | --- |
| How do new restaurants join? | Self sign-up, on a **14-day free trial** of the Professional plan | `PLATFORM_SIGNUP_MODE=trial`, `PLATFORM_TRIAL_DAYS`, `PLATFORM_TRIAL_PLAN` |
| Plans and prices | Starter, Professional, Enterprise (codes `STARTER`, `BUSINESS`, `CHAIN`). The prices are **placeholders**: set the real ones in **Platform > Plans** before selling | Database table `plan` |
| Grace period | **7 days** after an unpaid trial or month, then suspended | `PLATFORM_GRACE_DAYS` |
| Taking payment | Bank transfer or cheque, **recorded by hand** in the Platform area; or PayHere by card, once [the merchant account is set up](../go-live.md) | |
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

## Start using it

1. **First platform admin**, once for each database. The person signs up first, then on a developer PC:

   ```powershell
   pnpm --filter @dineflow/api platform:admin name@example.com SUPER
   ```

   On the live server use the command in [go-live](../go-live.md), step 4. After that, add people in **Platform admins**. `SUPPORT` can only look.
2. **Prices:** **Platform > Plans > Edit**. Type rupees (12900 = LKR 12,900.00). An empty limit means no limit.
3. **Bank details** that owners see: `PLATFORM_PAYMENT_INSTRUCTIONS` in the settings file.

For developers: the code is in `apps/api/src/platform` (the rules are in `lifecycle.ts`) and `apps/web/src/Components/Portal/Platform`.

## Common problems

| You see | Why | Do this |
| --- | --- | --- |
| `No DineFlow account uses ...` | The person has not signed up yet | Sign up on the website (and confirm the email, or use the seed user), then run it again |
| No **Balasuriya Group** section in the sidebar | You are not a platform admin, or the page was open before you were added | Add the person as in "Start using it", then reload the page |
| `Only a SUPER platform admin can do this` | You are SUPPORT | Ask a SUPER admin, or change your role in **Platform admins** |
| `Your Starter plan allows 2 tills` | The plan limit | Disable an unused till, or change the plan in **Platform > Restaurants > (restaurant) > Change plan** |
| `New restaurants are set up by Balasuriya Group` | `PLATFORM_SIGNUP_MODE=invite` | Create it in **Platform > Restaurants > New restaurant** |
| A till says "Sales stay saved on this till" | The restaurant is suspended | Record the payment or **Reactivate**; the till uploads on its next try |
| API stops at start with `PLATFORM_GRACE_DAYS must be a whole number...` | A typo in `.env` | Fix the value (0 to 365) |
| `relation "subscription" does not exist` | The migration did not run | Check the API log at start-up; run `pnpm --filter @dineflow/api migration:run` |

## Invoices, till updates and backups

- **Customer subscription invoices & printable receipts:** **Platform > Restaurants > (restaurant)** can issue open invoices (emailed to the owner) and void them; recording a payment settles an open invoice or creates a paid receipt. Both Platform and **Billing** provide a **View / Print** invoice dialog.
- **Till auto-update:** **Platform > POS updates** publishes Windows POS installer releases (`/pos-updates/latest` and `latest.yml`) and shows every till's installed version. Releases go out in steps (0/10/25/50/100% of tills). Tills download and verify them on check-in and install them by themselves when free; managers can postpone up to 3 days or install at once. See [pos-auto-update.md](pos-auto-update.md).
- **Automated cloud database & document backups:** `BackupService` runs daily at 01:00 Sri Lanka time (`BACKUP_ENABLED=true`), uploads gzipped `pg_dump` and tax-document archives to S3/Garage, prunes archives older than `BACKUP_RETENTION_DAYS`, and exposes history/downloads/manual trigger in **Platform > Backups**.
