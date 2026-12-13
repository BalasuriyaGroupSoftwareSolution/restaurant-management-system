# Acceptance tests: customers, customer intelligence, promotions and loyalty

Branch `feat/customer-intelligence`, stages 2 to 12 of
[`customer-intelligence-and-promotions.md`](../customer-intelligence-and-promotions.md).
User guide: [`customers-and-promotions-guide.md`](../customers-and-promotions-guide.md).

## A. Automated tests

```powershell
pnpm typecheck; pnpm lint
pnpm --filter @dineflow/api test
pnpm --filter @dineflow/promotion-core test
pnpm --filter @dineflow/pos test
# e2e drops the schema: point it at a scratch database, never the dev one
$env:DB_NAME = "dineflow_e2e_ci"; $env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
pnpm --filter @dineflow/pos test:smoke
```

| # | Area | Test | Passes when |
| --- | --- | --- | --- |
| A1 | Customers | `customers.e2e-spec.ts` | Codes and normalised phones; same number written another way refused; search; till saves update or add; audit log; only paid orders count; deactivated stays deactivated; incremental till sync; role permissions; erase keeps sales |
| A2 | Engine | `promotion-core` (30 tests) | Every promotion type and example A to F, stacking, limits, coupons (shared and unique), same answer every time |
| A3 | Promotions | `promotions.e2e-spec.ts` | Draft, approval, versions, pause/resume/end/archive, bad rules refused, preview with tax-engine tax, cashier cannot see or approve |
| A4 | Till and cloud | `promotion-sync.e2e-spec.ts` | Till gets only approved active promotions; cloud repeats the check and counts once; a discount it cannot repeat is flagged, not refused; offline over-limit flagged; refund gives the use back |
| A5 | Intelligence | `customer-intelligence.e2e-spec.ts` | Starting groups; NEW, REGULAR from paid orders; void and refund do not count; manager rules; nightly run moves customers; group promotion preview; suggestions approved into a one-customer promotion |
| A6 | Loyalty and coupons | `loyalty-coupons.e2e-spec.ts` | Unique codes only for "unique codes" promotions; code counted once and second use flagged; voided code leaves the till; nothing earned while off; points earned once however often an order arrives; tiers; refund reverses once; audited adjust; points worth less than the discount refused |
| A7 | Offline conflicts | `loyalty-coupons.e2e-spec.ts` | Two tills offline: one code use VALID, the other FLAGGED; points spent twice give a negative balance with a note; refund restores it |
| A8 | Isolation | customers, promotions, intelligence, loyalty e2e | Another restaurant sees none of the customers, groups, suggestions, promotions, points or codes, and gets 404 when it tries to change them |
| A9 | Till | `apps/pos` vitest | Customer find/add offline; automatic promotions, free lines, removal needs a manager, coupons, 24-hour pause; points: minimum, maximum, pause, pending offline use stays deducted, rules or codes withdrawn by the cloud leave the open order |
| A10 | Till screen | Electron smoke test at 1024x768 | Customer, promotion with a free item, manager removal, offline sale with a unique code and 100 points, cash and change, then the cloud gets the code and points |
| A11 | Database | `migration:generate` | No differences on a fresh database and on the dev database; `migration:revert` and run again work |

## B. Checks by hand (back office, preview server)

| # | Check | Result |
| --- | --- | --- |
| B1 | Customer dashboard, list, profile, edit, deactivate | Done in Stage 3 |
| B2 | Promotion form with preview, approval, detail page | Done in Stage 5 |
| B3 | Customer groups page and member list | Done in Stage 8 |
| B4 | Offer suggestions: approve one, see the new promotion | Done in Stage 9 |
| B5 | Loyalty settings saved with a Gold tier; +250 points with a reason shows in history; 10 unique codes made; Coupons report | Done in Stage 10 (screenshots sent) |

## C. Results (13 December 2026)

| Suite | Result |
| --- | --- |
| API unit | 45 files, 211 passed |
| API e2e (scratch database) | 12 files, 90 passed |
| promotion-core | 30 passed |
| POS | 17 files, 99 passed |
| Electron smoke test, 1024x768 | 52 checks passed, 2 runs |
| `pnpm typecheck` | 13 of 13 tasks pass |
| `pnpm lint` | 0 errors; the 4 warnings were there before this work |
| `migration:generate` | No changes (fresh database and dev database) |

## D. Not covered

- Points and coupon codes on two real tills at once: tested between the cloud and test tills
  (A7), and on one real till in the smoke test, not on two Electron tills.
- `customer.export` and sending messages to customers: not built (nothing sends messages yet).
- "Redemption probability" for suggestions: not shown until there is real redemption history.
- Profit impact for suggestions: not built. Each suggestion shows only its estimated cost (the
  discount on the customer's usual order). The plan said profit would use recipe cost.
