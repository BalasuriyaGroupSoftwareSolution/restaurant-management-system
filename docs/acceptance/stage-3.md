# Stage 3 acceptance tests: menu and catalog

Stage 4 code does not start until every test below has passed and the results are
recorded at the bottom of this file.

## What Stage 3 added

- `packages/tax-core`: country-neutral tax categories (STANDARD, ZERO_RATED, EXEMPT,
  OUT_OF_SCOPE), price modes (INCLUSIVE, EXCLUSIVE), rate tables with effective dates,
  and money helpers. Money is always whole minor units (cents); rates are basis points.
- `packages/tax-country-lk`: the Sri Lanka pack. The standard VAT rate (18% from
  1 Jan 2024) and its source are data in the pack, not code, so a rate change is a new
  pack version, never an edit in the POS or API.
- API (`apps/api/src/catalog`): categories, products with variants (sizes), modifier
  groups (extras with min and max choices), per-branch price and availability, the
  resolved menu for one branch, and an append-only price history.
- Migration `AddCatalog`.
- Dashboard: **Manage the menu** on the portal dashboard (`/menu`).

Rules built in:

- Items are archived, never deleted, so old orders and offline tills can still find them.
- Every price change (default, variant or branch price) is written to `price_change`
  with who changed it. Orders (Stage 6) copy the price they were sold at, so a later
  change never alters a past sale.
- The shared menu can be changed only by OWNER, ADMIN or a MANAGER who works across all
  branches. A manager tied to one branch can only set that branch's prices and availability.
- Tax category and unit must exist in the tenant's country pack.

## A. Automated tests (each developer)

Same set-up as Stage 2 (throw-away PostgreSQL on port 5543 and the `$env:` values from
`docs/acceptance/stage-2.md`), then:

```powershell
node scripts/verify-stage1.mjs
pnpm --filter @dineflow/api test:e2e
pnpm --filter @dineflow/api migration:generate src/database/migrations/Check
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Stage 1 checks | `node scripts/verify-stage1.mjs` prints ALL PASSED (tax-core and tax-country-lk tests included) |
| A2 | Stage 2 e2e still passes | `tenancy.e2e-spec.ts` passes |
| A3 | Schema matches the code | `migration:generate ...Check` says "No changes in database schema were found" |
| A4 | Country pack | e2e: `GET /tax/pack` returns LK with a STANDARD rate |
| A5 | 50-item menu | e2e: 5 categories, a modifier group and 50 products are created; `GET /menu/products` lists 51 with the kottu |
| A6 | Validation | e2e: a price of 12.5 cents, an unknown unit, a modifier group with min above max, and a duplicate SKU are all refused |
| A7 | Variants and modifiers | e2e: the kottu keeps Regular and Large in order and is linked to Extras |
| A8 | Branch prices | e2e: branch 1 sells Item 1 at 555.00, hides Item 2 and the Large kottu; branch 2 still has default prices and all items |
| A9 | Old prices kept | e2e: price history for Item 1 shows null to 500.00, 500.00 to 520.00 and branch 1's 555.00; a rename adds nothing |
| A10 | Archive, not delete | e2e: an archived item leaves the branch menu but can still be read; a category with active items cannot be archived |
| A11 | Branch manager limits | e2e: a manager of branch 1 can set branch 1 prices, but gets 403 for branch 2 and for any change to the shared menu |
| A12 | Tenant isolation | e2e: another tenant sees no products, gets 404 on them, cannot price them in its own branch, cannot use their categories, and gets 403 on the branch menu |
| A13 | CI | On the Stage 3 PR, `build-and-test` and `api-e2e` are green |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Migration on the dev database | `pnpm dev:api` | Log shows `AddCatalog` ran once; a second start runs nothing |
| B2 | Build a menu in the dashboard | Log in to the portal, create a tenant, tax profile and branch (Stage 2 API), open **Manage the menu**, add 2 categories and 5 items | Items appear under their categories with VAT-inclusive or exclusive shown |
| B3 | Branch price by hand | In the menu screen, pick a branch, click **Change** on an item and type 999.50; untick **Sold here** on another | The price shows for that branch only; switching branch shows the default |
| B4 | Money input | Type `12.345` as a price | The form refuses it (more than 2 decimals) |

## C. Results

| Developer | Date | A1 | A2-A12 (e2e) | A13 | B1 | B2 | B3 | B4 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |
