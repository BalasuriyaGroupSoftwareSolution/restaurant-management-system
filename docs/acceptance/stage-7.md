# Stage 7 acceptance tests: sending till orders to the cloud

## What Stage 7 added

- **Upload** `POST /sync/push` (device credentials). A till sends its outbox, oldest first, up to 50 events at a time.
  - Every event is stored as it arrived in `sync_event` (migration `AddOrderSync`), kept forever.
    The unique key (tenant, idempotency key) makes a retry harmless: the cloud answers
    `DUPLICATE` and changes nothing.
  - Order events carry the whole order. `sales_order` keeps the copy with the highest
    version, so a late or out-of-order event never undoes a newer change (`STALE`).
  - Refused events (`REJECTED`, with the reason) are still kept in `sync_event`, and on the till.
    Reasons: wrong till prefix on the receipt number, an order that belongs to another till, missing fields.
  - **Tax check**: the cloud recalculates each order with its own copy of the same tax pack.
    A difference never refuses the sale; the order is flagged `MISMATCH` for a manager.
  - Tenant, branch and till always come from the device credentials, never from the request.
  - The API accepts JSON bodies up to 2 MB (was 100 KB), for batches of orders.
- `GET /sync/state`: the highest receipt number the cloud has from this till. After a backup
  restore the till continues after it, so a receipt number is never used twice.
- **Till**: sends the outbox every 5 seconds while there is something to send, and at every
  check-in. If the cloud cannot be reached it waits 5 s, 10 s, 20 s... up to 5 minutes.
  An entry is marked `SYNCED` only after the cloud answered for it. A failed upload never stops
  check-in, so it can never trigger the 72-hour lock on its own. After a restore, selling resumes
  only when the outbox is sent and receipt numbers are caught up.
- Status bar: "N changes waiting to upload" or "All orders uploaded", and a red count of refused entries.
- **Dashboard**: **Orders from tills** (`/orders`): one branch and trading day, totals, and orders whose tax check differs.

These are receipts and sales records only. VAT tax invoices are issued by the cloud in Stage 10.

## A. Automated tests

```powershell
pnpm --filter @dineflow/api test:e2e        # with the e2e database from stage-2.md
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; tenancy, catalog and sync e2e pass |
| A2 | Schema | `migration:generate ...Check` says "No changes"; `migration:revert` then `migration:run` works |
| A3 | Applied once | sync-push e2e: 3 events applied; the same 3 again are DUPLICATE and no rows are added |
| A4 | Order of arrival | sync-push e2e: version 5 then version 4 leaves version 5 |
| A5 | Same batch twice at the same moment | sync-push e2e: every event applied exactly once |
| A6 | Refusals kept | sync-push e2e: wrong till prefix, broken order, id mismatch, another till's order: REJECTED with a reason, all in `sync_event` |
| A7 | Tax check | sync-push e2e: tampered totals are saved and flagged MISMATCH |
| A8 | Scope and limits | sync-push e2e: 51 events or a bad key gives 400; bad credentials 401; another tenant gets 404 |
| A9 | Offline then online | `outbox-push.spec.ts`: 10 changes made offline are all sent, oldest first, when online |
| A10 | Lost answer | `outbox-push.spec.ts`: the cloud saved but the till never heard; the retry applies nothing twice |
| A11 | Backoff | `outbox-push.spec.ts`: 5, 10, 20, 40, 80, 160 s, then at most 300 s |
| A12 | Batches | `outbox-push.spec.ts`: 120 changes go as 50 + 50 + 20 |
| A13 | Restore | `outbox-push.spec.ts`: after restoring an older backup the next receipt is T1-000004, not a reused number |
| A14 | Real app | smoke test: an order reaches the cloud in seconds; after the app is killed and restarted offline, then back online, the cloud has all 51 orders |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Order reaches the dashboard | Take an order on a till, open **Orders from tills** | It shows within 30 seconds with the same total |
| B2 | Offline day | Unplug the network, take 20 orders, plug it back in | The status bar counts the waiting changes, then shows "All orders uploaded"; the dashboard shows all 20 |
| B3 | Cable pulled mid-upload | Take 50 orders offline, plug in, pull the cable again after 1 second, then plug in | Dashboard shows exactly 50 orders, none twice |
| B4 | Two tills | Take orders on T1 and T2 at the same time | Each till's orders show with its own receipt numbers |
| B5 | Restore | Back up, take 3 orders, restore the backup, reconnect, take an order | The new receipt number continues after the highest one in the dashboard |

## C. Results

| Developer | Date | A1-A2 | A3-A8 (API e2e) | A9-A13 (POS) | A14 (smoke) | B1 | B2 | B3 | B4 | B5 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | |

All of A and B must pass before Stage 8.
