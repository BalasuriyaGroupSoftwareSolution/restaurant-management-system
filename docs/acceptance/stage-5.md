# Stage 5 acceptance tests: offline menu cache

## What Stage 5 added

- **Menu feed** `GET /sync/pull?cursor=` (device credentials). Sends every menu row
  (categories, products, sizes, modifier groups, modifiers, and this branch's own prices)
  that changed since the till's cursor, oldest change first, in pages (`hasMore`).
  - Each catalog row records the database transaction that last wrote it (column
    `syncTxid`, set by a trigger; migration `AddMenuSync`). The feed only reads up to the
    oldest transaction still running, so a slow save can never be skipped by a till.
  - Rows are archived, never deleted, so a till offline for a week still learns an item went away.
  - Another tenant's rows, and other branches' prices, are never sent.
  - The response carries the tenant's currency, country, time zone and **tax pack
    version**. A till with different tax rules stops selling and asks for an update.
- **One menu rule for cloud and till**: `resolveBranchMenu` in `packages/shared-types`
  (branch prices, items not sold here, archived rows). The dashboard's `/branches/:id/menu`
  and the till both use it.
- **Till**: stores the menu in its encrypted database (`menu_row`), saving each page and
  its cursor in one transaction. Pulls at pairing, at each check-in, and every 30 seconds
  while online. The menu screen reads only from the local database.
- A till may not sell until it has a menu, and a restored backup clears only after staff
  **and** menu are fresh again.

## A. Automated tests

```powershell
pnpm --filter @dineflow/api test:e2e        # with the e2e database from stage-2.md
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; tenancy and catalog e2e pass |
| A2 | Schema | `migration:generate ...Check` says "No changes"; `migration:revert` then `migration:run` works |
| A3 | First pull, paged | sync e2e: 11 rows arrive in 4 pages of 3, each once; settings carry LKR, LK, Asia/Colombo and the pack version |
| A4 | Only what changed | sync e2e: nothing changed sends nothing; a price change, an archive, a new modifier link and a branch price send exactly those 4 rows |
| A5 | Scope | sync e2e: till 1 never gets branch 2's prices; another tenant's till gets nothing; a disabled till gets 401; a bad cursor gets 400 |
| A6 | Slow transaction not skipped | sync e2e: while a transaction is open, a later committed change is held back; after the commit both arrive |
| A7 | Till: paged download, no selling without a menu | `menu-sync.spec.ts` |
| A8 | Network unplugged, restart | `menu-sync.spec.ts` and the smoke test: the menu loads from the local database |
| A9 | Price change within 1 minute | smoke test: "Price change reached the till in N s (limit 60 s)" |
| A10 | Branch price, archived size and category | `menu-sync.spec.ts` |
| A11 | Tax rules mismatch | `menu-sync.spec.ts`: a newer pack version in the cloud blocks selling |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Real menu on a till | Build a menu in the dashboard, pair a till | The till shows the same categories, items and prices as **Manage the menu** for that branch |
| B2 | Network unplugged | Pull the network cable, restart the PC, open the POS | Status shows Offline; sign-in works; the full menu shows |
| B3 | Price change | Cable in. Change a price in the dashboard and start a stopwatch | The new price shows on the till within 1 minute |
| B4 | Branch price | Set a branch price for the till's branch, and a different one for another branch | The till shows only its own branch's price |
| B5 | Archive | Archive an item in the dashboard | It disappears from the till within 1 minute |

## C. Results

| Developer | Date | A1-A2 | A3-A6 (API e2e) | A7-A11 (POS) | B1 | B2 | B3 | B4 | B5 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | |
