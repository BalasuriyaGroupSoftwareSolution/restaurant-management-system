# Acceptance tests: vouchers, bulk generation and corporate benefits

Branch `feat/vouchers-corporate`. Plan and design:
[`vouchers-and-corporate-benefits.md`](../vouchers-and-corporate-benefits.md).
Each stage adds its own section here as it is built.

## Stage 1: voucher engine (`packages/voucher-core`)

Pure TypeScript, no database, used later by both the till and the cloud. It
holds secure code generation, reading typed and scanned codes, the voucher
checks, the stored-value maths, the offline rules and the rule for settling
two tills that used the same voucher offline.

### Files

| File | What it does |
| --- | --- |
| `packages/voucher-core/src/codes.ts` | `generateCode`, `generateCodes`, `parseCode`, `formatCode`, `qrPayload` |
| `packages/voucher-core/src/types.ts` | Voucher kinds, statuses, offline policies, refusal reasons |
| `packages/voucher-core/src/check.ts` | `checkVoucher`, `eligibleAmount`, `offlineDecision` |
| `packages/voucher-core/src/conflicts.ts` | `settleRedemptions` (two tills, one voucher) |
| `packages/voucher-core/src/voucher.spec.ts` | 26 tests |

### Step by step (PowerShell, from the repository folder)

1. Get the branch and install.

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow
   git switch feat/vouchers-corporate
   pnpm install
   ```

   Expected: `Done in ...`, no errors (the deprecation and peer warnings were there before).

2. Run the tests.

   ```powershell
   pnpm --filter @dineflow/voucher-core test
   ```

   Expected: `Test Files 1 passed (1)` and `Tests 26 passed (26)`.

3. Build the package (the API and the till import the built copy).

   ```powershell
   pnpm --filter @dineflow/voucher-core build
   ```

   Expected: no output after `tsc -p tsconfig.json`; a `dist` folder appears in `packages/voucher-core`.

4. Try it by hand: make five codes and read one back.

   ```powershell
   node --input-type=module -e "import('./packages/voucher-core/dist/index.js').then(v => { const c = v.generateCodes(5, 'NY27'); c.forEach(x => console.log(v.formatCode(x))); console.log(v.parseCode(c[0].toLowerCase())); console.log(v.parseCode(c[0].slice(0, -1) + 'A')) })"
   ```

   Expected: five lines like `NY27-K7QM-3XRT-9PWA-C`, all different, with no `0`, `O`, `1`, `I` or `L`;
   then `{ ok: true, code: 'NY27-...', ... }` for the lower-case copy, and usually
   `{ ok: false, reason: 'BAD_CHECK', ... }` for the copy with a changed last character
   (if the last character was already `A`, it reads back as OK: run it again).

### What the tests prove

| # | Requirement | Test | Passes when |
| --- | --- | --- | --- |
| V1.1 | Secure, unpredictable codes | `codes` | 12 characters from the CSPRNG, no look-alikes, no shared starts between consecutive codes |
| V1.2 | Duplicate code prevention | `codes` | 1,000 codes all different; a code that already exists is skipped |
| V1.3 | QR / barcode identification | `codes` | Grouped, lower-case, spaced and `DFV1:` QR forms all read as the same code |
| V1.4 | Typing mistakes | `codes` | One wrong character or two swapped neighbours is caught before any lookup |
| V1.5 | Valid redemption | `checkVoucher: stored value` | Bill 3,500, voucher 1,500: 1,500 taken, 2,000 left to pay |
| V1.6 | Partial and full redemption | `checkVoucher: stored value` | Partial keeps the rest; full redemption loses the rest and warns the cashier |
| V1.7 | Invalid, expired, cancelled, used | `checkVoucher: stored value` | 13 refusals, each with a plain message |
| V1.8 | Branch and product restrictions | `checkVoucher: stored value` | Wrong branch refused; drinks-only voucher pays only for drinks |
| V1.9 | Offline safeguards | `offline` | Online-only refused offline; limited per till; locked to one till; same till cannot spend twice; cache older than 24 h refused |
| V1.10 | Multiple-terminal conflicts | `settleRedemptions` | Applied in till time order, second one flagged, balance never negative, refund gives the use back, same result in any sync order |

---

## Before stages 2 to 12: test databases

The API e2e tests **delete every table** in the database named by `DB_NAME`.
Point them at a scratch database, never at your dev database.

1. Start PostgreSQL (Docker Desktop must be running).

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow
   docker compose up -d
   ```

   Expected: `Container dineflow-db-dev  Running` (or `Started`).

2. Make the scratch database once.

   ```powershell
   docker exec dineflow-db-dev psql -U postgres -c "CREATE DATABASE dineflow_e2e_v"
   ```

   Expected: `CREATE DATABASE`. If it says it already exists, that is fine.

3. In every PowerShell window you use for e2e tests, set these first:

   ```powershell
   $env:DB_NAME = "dineflow_e2e_v"; $env:E2E_DATABASE = "true"
   ```

4. Build the shared packages once after `git pull` (the API and the till use the built copies).

   ```powershell
   pnpm --filter "./packages/*" build
   ```

   Expected: each package ends with no errors.

## Stage 2: plans, modules and add-ons (entitlements)

Which plan has which voucher features, add-on requests and approval by the
platform team. Migration `1797200000000-AddFeatureEntitlements`.

| File | What it does |
| --- | --- |
| `packages/shared-types/src/entitlements.ts` | `FeatureKey` (the `voucher.*` keys), plan mapping |
| `apps/api/src/entitlements/entitlements.service.ts` | `has`, `enabledKeys`, plan plus approved add-ons |
| `apps/api/src/entitlements/feature.guard.ts` | `@TenantFeature(features, permission)` on every route |
| `apps/api/test/entitlements.e2e-spec.ts` | Plans, requests, approval, refusal |

```powershell
cd C:\dev\BalasuriyaGroup\dineflow\apps\api
pnpm test -- entitlement-rules
pnpm test:e2e -- test/entitlements.e2e-spec.ts
```

Expected: both end with `Tests  N passed (N)` and no `failed`.

What it proves: Starter (Basic) has no vouchers; Business (Professional) has
normal, discount and gift vouchers, export and bulk generation; Chain
(Enterprise) adds corporate, employee allocation, analytics and multi-branch.
A restaurant can ask for an add-on, the platform team approves or refuses it,
and an approved add-on switches the feature on without changing the plan.
Promotions, coupons and loyalty are not gated.

## Stages 3 to 6: voucher campaigns and issuing (Cloud API)

Migration `1797210000000-AddVouchersAndCorporate` (voucher, corporate and
ledger tables, all with `tenantId`). Campaigns, issuing one or many vouchers,
cancel, balance correction, CSV export.

| File | What it does |
| --- | --- |
| `apps/api/src/vouchers/entities/voucher.entities.ts` | Campaign, batch, voucher, ledger, redemption, reservation |
| `apps/api/src/vouchers/vouchers.service.ts` | Campaigns, issue, generate, cancel, adjust, export, print |
| `apps/api/src/vouchers/vouchers.controller.ts` | `/vouchers/...` routes |

1. Run the migration on your **dev** database (not the scratch one).

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow\apps\api
   Remove-Item Env:DB_NAME -ErrorAction SilentlyContinue
   pnpm migration:run
   ```

   Expected: `Migration AddVouchersAndCorporate1797210000000 has been executed successfully.` (or nothing new to run).

2. Run the tests (in a window where `DB_NAME` is the scratch database, see above).

   ```powershell
   pnpm test:e2e -- test/vouchers.e2e-spec.ts
   ```

   Expected: `Tests  15 passed (15)`.

What it proves: an owner makes and starts a gift campaign and a cashier cannot;
a paid voucher cannot be set to "trust offline"; codes look like
`GIFT-XXXXXXXXXXXXX`; every change to a balance is a ledger line; the CSV holds
the codes, defuses spreadsheet formulas and is written to the audit log.

## Stage 7: redemption on the till, offline and conflicts (Cloud API)

| File | What it does |
| --- | --- |
| `apps/api/src/vouchers/voucher-redemption.service.ts` | Till feed, lookup, hold (reserve), release, settling synced orders, flagged uses |
| `apps/api/src/vouchers/voucher-rules.ts` | Code hashing for the till cache (`tillHashKey`, `codeHash`) |

Same command as above (`vouchers.e2e-spec.ts`). The tests in it for this stage:

| # | Requirement | Passes when |
| --- | --- | --- |
| V7.1 | Typed or scanned code | Lower case, spaces or dashes all find the voucher |
| V7.2 | Plain errors | Unknown code and a typing mistake get different, plain answers |
| V7.3 | Two tills, online | A hold on one till stops the other spending the same money; sending twice is safe |
| V7.4 | Two tills, offline | Till time decides; the late use is flagged; the balance never goes below 0 |
| V7.5 | Flagged uses | A manager decides (absorb, bill the company, staff follow-up); a cashier cannot |
| V7.6 | Refunds | A refund gives the value back; refunding the earlier sale covers the later one in full |
| V7.7 | Cancelled voucher | Refused on the till; a sale after cancelling is flagged |
| V7.8 | Discount voucher | Works through its promotion and is counted once |
| V7.9 | Plan | On a plan without vouchers, pages say so and the till feed is empty |

## Stage 8: corporate benefits (Cloud API)

| File | What it does |
| --- | --- |
| `apps/api/src/corporate/corporate.service.ts` | Companies, agreements, money, employees, allowances, statements |
| `apps/api/src/corporate/corporate.controller.ts` | `/corporate/...` routes |

```powershell
pnpm test:e2e -- test/corporate.e2e-spec.ts
```

Expected: `Tests  9 passed (9)`.

What it proves: corporate is a Chain (Enterprise) feature; an agreement starts
only after someone checks its money rules, and changing a rule needs a new
check; prepaid money is held for the company and drawn down by uses; a
postpaid statement bills what was used (or the face value, if set); a voided
statement frees its uses; monthly allowance from a CSV of employees, safe to
run twice, with carry-over only when set; erasing an employee keeps the
amounts; another restaurant cannot see the company.

## Stage 9: voucher payments on the till (POS)

POS migration 11 `vouchers` (voucher cache, local uses, `orders.vouchers`).

| File | What it does |
| --- | --- |
| `apps/pos/src/main/pos/vouchers.ts` | Voucher cache, offline answers |
| `apps/pos/src/main/pos/pos-service.ts` | `checkVoucher`, `payVoucher`, manager override |
| `apps/pos/src/renderer/screens/VoucherPayPanel.tsx` | The Voucher tab on the Pay screen |
| `apps/pos/src/main/pos/vouchers.spec.ts` | 6 tests |

1. Run the till tests.

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow\apps\pos
   npx vitest run
   ```

   Expected: every test file passes, including `vouchers.spec.ts (6 tests)`.

2. Try it by hand.
   - Start the API and the till (`pnpm dev` in the repository folder). Sign in to Cloud as the owner of a restaurant on the Business or Chain plan.
   - Cloud: Vouchers > Voucher campaigns > New campaign: kind "Gift (has a value)", value 5,000, offline "Limited", 2,000. Start it, then Issue one voucher. Copy the code.
   - Till: check in again (or restart it) so it gets the plan and the vouchers. Ring up a bill of 1,350, press Pay, open the **Voucher** tab, type the code in lower case and press Enter.
   - Expected: "Gift ... 5,000 on the voucher, 1,350 will be taken, 3,650 left". Press **Take voucher**. The bill is paid and the receipt shows `Voucher ****` and the last 4 characters only.
   - Pull out the network cable (or stop the API) and try the same voucher on a new bill of 3,000. Expected: the till takes at most the offline limit (2,000) and asks for the rest another way.
   - As a cashier, a voucher whose rule fails (for example a minimum bill) shows the reason and a **Manager override** button: the manager picks their name, types their PIN and a reason.

## Stage 10: Cloud pages

| Page | Route |
| --- | --- |
| Voucher campaigns, new campaign | `/vouchers` |
| Campaign: issue one, make many, export CSV, print, cancel, correct a balance | `/vouchers/campaigns/:id` |
| Print sheet with QR code and barcode | `/vouchers/print?campaignId=...` |
| Voucher uses needing a decision | `/vouchers/uses` |
| Corporate companies and statements | `/corporate` |
| Company: agreements, employees, CSV import | `/corporate/accounts/:id` |
| Agreement: money rules, prepaid money, allowances, statements | `/corporate/agreements/:id` |

1. Typecheck and lint.

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow\apps\web
   npx tsc -p tsconfig.app.json --noEmit
   npx eslint src/Components/Portal/Vouchers src/Components/Portal/Corporate
   ```

   Expected: no output from either.

2. By hand: open Cloud, the left menu has a **Vouchers** group (Voucher campaigns, Voucher uses, Corporate, Voucher reports). On a Starter plan each page says the feature is not in the plan and links to Modules.
3. Print: on a campaign press **Print**. Expected: one card per voucher with a QR code and a barcode; scan the QR with a phone camera and it reads `DFV1:` followed by the code. Use the browser's print (Ctrl+P); the menu and buttons do not print.

## Stage 11: voucher reports

| File | What it does |
| --- | --- |
| `apps/api/src/voucher-reports/voucher-reports.service.ts` | `GET /voucher-reports?from=&to=&branchId=` |
| `apps/web/src/Components/Portal/Vouchers/VoucherReportsPage.tsx` | `/vouchers/reports` |

Tested in `vouchers.e2e-spec.ts` (run as in stage 3). What it proves: gift
voucher value owed at the start, plus issued, minus used, plus given back,
plus or minus corrections, minus cancelled, lost and turned into points,
equals the value owed at the end, and that equals the sum of the vouchers'
balances. Discounts from discount vouchers are a separate figure. A cashier
cannot open the report.

By hand: Cloud > Vouchers > Voucher reports. Expected: "Gift vouchers (money
owed to customers)", the discount figure, uses needing a decision, and on
Chain a Corporate panel with prepaid money held and amounts owed by companies.

## Stage 12: roles and tenant isolation

```powershell
cd C:\dev\BalasuriyaGroup\dineflow\apps\api
pnpm test:e2e -- test/voucher-roles.e2e-spec.ts
```

Expected: `Tests  10 passed (10)`.

What it proves: for Owner, Admin, Manager, Accountant and Cashier, every
voucher, corporate and report route is allowed exactly when the role's default
permissions say so (anything else gets 403); someone who is not staff gets
nothing; another restaurant cannot reach the vouchers, companies, agreements
or figures from Cloud or from its till, and its report is empty; a branch
manager's report shows only their branch and no company money.

## Remaining items: accountant access, roles page, selling gift vouchers on the till

### Files

| File | What it does |
| --- | --- |
| `apps/api/src/corporate/corporate.controller.ts` | Accountants (`corporate.settle`) may open companies and agreements and check money rules |
| `apps/api/src/entitlements/feature.guard.ts` | `TenantFeatureAny`: any one of several permissions |
| `apps/web/src/Components/Portal/Roles/RolesPage.tsx` | Staff > Roles & permissions |
| `apps/api/src/vouchers/voucher-sales.service.ts` | `POST /sync/vouchers/sell` and `/sync/vouchers/sales/:saleId/void` |
| `apps/api/src/database/migrations/1797220000000-AddVoucherTillSales.ts` | `voucher_sale` table, `voucher_campaign.tillSale` |
| `apps/pos/src/main/pos/voucher-sales.ts` | Selling, retry, cancel and take back on the till; the slip |
| `apps/pos/src/main/db/migrations.ts` | Till migration 12 `voucher-sales` |
| `apps/pos/src/renderer/screens/GiftVoucherDialog.tsx` | The till's Gift vouchers screen (from the Shift panel) |
| `apps/pos/src/main/pos/voucher-sales.spec.ts` | 4 till tests |

### Step by step (PowerShell)

1. Cloud tests (they drop and rebuild the test database's tables; use a test database only).

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow\apps\api
   pnpm test:e2e -- test/vouchers.e2e-spec.ts test/voucher-roles.e2e-spec.ts test/corporate.e2e-spec.ts
   ```

   Expected: `Tests  36 passed (36)`.

2. Till tests.

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow\apps\pos
   npx vitest run src/main/pos/voucher-sales.spec.ts
   ```

   Expected: `Tests  4 passed (4)`.

3. By hand.
   1. Run the database migrations (`cd apps\api; pnpm migration:run`), then start the API, the web app and the till as usual.
   2. Cloud, as the owner: **Staff > Roles & permissions**, choose **Accountant**. Untick and tick a permission, press **Save**, then **Back to starting permissions**. Expected: the audit log has "role_permissions.updated" lines.
   3. Sign in as an accountant: **Corporate** opens companies and agreements; there are no Edit or New buttons; **Check money rules** works.
   4. As the owner: **Vouchers > New campaign**, gift voucher, the customer buys it, value 5,000, tick **Sell these vouchers on the till**, save and make it **Active**.
   5. On the till: check in (or wait for the next sync), open a shift with a float of 1,000, then **Shift > Gift vouchers**. Choose the campaign, **Cash**, **Sell and print**.
      Expected: the slip shows GIFT VOUCHER, the full code, 5,000.00, the end date and "This is not a tax invoice"; the drawer opens; **Cash expected** is 6,000.00 and the shift shows "Gift vouchers sold (not sales)".
   6. Pay a bill with that voucher's code (Pay > Voucher). Expected: it is accepted.
   7. Sell another, then **Take back** with a reason and a manager's PIN. Expected: the drawer opens; in Cloud the voucher is Cancelled; **Voucher reports** shows 2 sold on tills and 1 taken back.
   8. Turn the internet off and try to sell. Expected: "Selling a gift voucher needs the internet".

What it proves: an accountant reads agreements but cannot change them; the
owner changes role rights on a page, with an audit trail; a till sells a
gift voucher only online, only for a campaign set up for it, never twice for
one sale (a lost answer is retried with the same sale id), and the money is
counted as owed to the customer and as cash in the drawer, never as a sale.

## All voucher tests at once

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
pnpm --filter @dineflow/voucher-core test
cd apps\api
pnpm test:e2e -- test/entitlements.e2e-spec.ts test/vouchers.e2e-spec.ts test/corporate.e2e-spec.ts test/voucher-roles.e2e-spec.ts
cd ..\pos
npx vitest run
```

Expected: no `failed` anywhere.
