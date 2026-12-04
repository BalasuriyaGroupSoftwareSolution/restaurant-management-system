# Stage 11 acceptance tests: back office (reports and stock)

## What Stage 11 added

All in the cloud and the dashboard. The till is unchanged: it already sends every order, payment
and kitchen ticket (Stages 7 to 9), and the back office works from those.

- **Sales reports** (`GET /reports/sales?from=&to=&branchId=`; leave out `branchId` for every branch
  the person may see; at most 92 days at a time). Dashboard: **Reports**.
  - Sales = paid orders by trading day: total, tax included, discounts, average order.
  - Refunds and voids shown apart, not as sales. Orders still open are counted.
  - Money taken by cash, bank card machine and connected card provider (refunds subtract).
  - By day, by hour (in the branch's time zone), by order type, best sellers (top 20), and
    kitchen speed (average minutes from ticket to ready, per station).
  - Orders whose till totals differ from the cloud's are counted, so a manager checks them.
  - These are management figures, not a VAT return.
- **Stock** (migration `AddStock`). Dashboard: **Stock**.
  - `stock_item`: shared by all branches; unit from the country pack (KG, L, EACH...), cost per unit,
    reorder level. Quantities are kept in thousandths (1.250 kg = 1250), so they never drift.
  - `recipe_line`: what one sold dish uses. A size (variant) can have its own recipe; otherwise the
    dish's recipe is used.
  - `stock_level` per branch and `stock_movement` for every change: **RECEIVE** (delivery; its cost becomes
    the item's cost), **WASTE** (reason required), **ADJUST** (reason required), **SALE**, **COUNT**.
    A level only changes together with its movement, in one transaction.
  - **Sales use up stock automatically** when a paid order reaches the cloud, once per sale (a database
    index refuses a second deduction for the same sale). Open and voided orders use nothing. A refunded
    sale keeps its deduction (the food was made); if the food went back into stock, book a correction.
    Modifiers (extras) have no recipe yet.
  - **Stock count** (reconciliation): type what was counted; DineFlow books the difference from what it
    expected as a COUNT movement and shows the difference and its value. Counts are kept as reports.
  - Low stock is flagged when a branch has less than the reorder level.

## A. Automated tests

```powershell
$env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all earlier e2e, POS and smoke tests pass |
| A2 | Items and recipes | `back-office.e2e-spec.ts`: unknown unit refused; duplicate name refused; recipe quantity with 4 decimals refused; size-only recipe saved |
| A3 | Deliveries and waste | e2e: delivery adds and updates the cost; waste without a reason refused |
| A4 | Sales use stock once | e2e: paid sale uses rice, chicken and milk from the recipes (the large tea uses its own recipe); sending it again, refunded, does not use more; open order uses nothing; chicken flagged low |
| A5 | Stock count | e2e: difference booked (-0.2 kg rice = -LKR 64.00 at LKR 320/kg); level becomes what was counted |
| A6 | Sales report | e2e: sales, refunds, voids, open; money by payment method; by order type and hour (12:00 Colombo); best seller; 12 minutes kitchen time; all-branch report; more than 92 days refused |
| A7 | Tenants apart | e2e: another tenant cannot see the stock, reports or change the recipe |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Set up stock | Dashboard, Stock: add Basmati rice (KG, cost 320, reorder 5) and Chicken (KG). Recipes: Biryani = 0.25 kg rice + 0.2 kg chicken | Saved; the recipe shows when the dish is chosen again |
| B2 | Delivery | Delivery of 10 kg rice | In stock 10 KG, value shown |
| B3 | Sale | Sell 2 Biryani on the till and pay | Within a minute rice is 9.5 KG and chicken has gone down 0.4 |
| B4 | Offline sale | Sell offline, then reconnect | Stock goes down only after the sale reaches the cloud, and only once |
| B5 | Waste | Waste 0.5 kg rice with a reason | Level drops; no reason is refused |
| B6 | Count | Type counted quantities, Save stock count | Count report shows expected, counted, difference and value; levels now equal the count |
| B7 | Reports | Reports for today, one branch and all branches | Totals match the till's shift report (X/Z) for cash and card |

## C. Results

| Developer | Date | A1-A7 | B1 | B2 | B3 | B4 | B5 | B6 | B7 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | |

All of A and B must pass before Stage 12.
