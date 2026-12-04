# Stage 6 acceptance tests: order taking and the tax engine

## What Stage 6 added

- **Tax engine** `calculateOrder` in `packages/tax-core`. All money is whole cents (BigInt), never floating point.
  - Prices may include tax (`INCLUSIVE`) or not (`EXCLUSIVE`), as set per product.
  - An order discount is shared across the lines in proportion to their amounts; line discounts come first.
  - **Rounding** comes from the country pack. The Sri Lanka pack uses the documented default for
    open IRD question Q10: VAT per rate on the order total, half-up, 2 decimals. The rounded
    tax is then shared back to the lines (largest remainder), so lines always add up to the total.
  - Untaxed categories (exempt, zero-rated) are listed in the pack, not in code.
  - Every result records the pack version that made it.
- **Golden cases**: 11 hand-worked Sri Lanka cases in `packages/tax-country-lk/src/golden.ts`. The
  cloud (`apps/api`) and the till (`apps/pos`) run the same cases, so both always calculate the same amount.
- **Till orders** (encrypted database, migration 3: `orders`, `order_lines`, `outbox`):
  - Dine in (table, guests), takeaway (customer name), delivery (phone, address).
  - Sizes, extras (with each group's min and max), notes, quantities.
  - The price is copied into the line when it is added. A later menu change does not alter it.
  - Receipt numbers per till (`T1-000001`). These are **receipt** numbers, not IRD tax invoice numbers:
    the till never issues a VAT tax invoice (see the design doc, IRD section).
  - Send to kitchen. After that a line cannot be changed, only voided.
  - Voids and discounts follow the role's permissions and maximum discount. Above that, a
    manager approves with their PIN on the same screen; the cashier stays signed in. Each is in the audit log with the approver.
  - **Never lose an order**: every change is saved in one SQLite transaction together with its
    outbox entry (UUIDv7 idempotency key and a full snapshot of the order) before the screen
    is told it worked. The database runs with `synchronous = FULL`. Stage 7 sends the outbox to the cloud.
- **Order screen**: open orders, new order buttons, menu tiles, size/extras dialog, cart, discount,
  send to kitchen, void, manager approval dialog.
- Receipts show the total including tax. VAT is not shown separately (open IRD question Q4, a setting later).

## A. Automated tests

```powershell
pnpm --filter @dineflow/tax-country-lk test
pnpm --filter @dineflow/api test
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all e2e suites pass |
| A2 | Engine rules | `engine.spec.ts`: inclusive and exclusive, discounts, allocation never loses a cent |
| A3 | Golden cases, three places | `lk.spec`, the API `golden.spec.ts` and the POS `tax-golden.spec.ts` each pass all 11 cases |
| A4 | Order with sizes and extras | `order-service.spec.ts`: 2 x Fried rice with egg + large tea = LKR 3,050.00, tax 465.25 |
| A5 | Price kept after a menu change | `order-service.spec.ts` |
| A6 | Approvals | `order-service.spec.ts`: 20% discount and a void after sending need a manager PIN; wrong PIN refused; audit log names the manager |
| A7 | Outbox | `order-service.spec.ts`: one entry per change, unique keys, full snapshot |
| A8 | Paused till takes no orders | `order-service.spec.ts`: after 72 hours offline, new orders are refused |
| A9 | 50 orders survive a crash | `order-service.spec.ts` (a separate process killed with SIGKILL) and the smoke test (the real app killed after 51 orders; all 51 there after the restart, offline) |
| A10 | Order screen | smoke test: order taken by tapping, 50% discount asks for approval, sent to kitchen |

## B. Manual tests (on a Windows till)

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Dine-in order | New dine in, table 5, add 3 items with a size and an extra, send to kitchen | Total matches a calculator; the lines cannot be changed after sending |
| B2 | Pull the plug | Unplug the network, take 10 orders, then end the POS in Task Manager (End task) | After restarting, all 10 orders are in Open orders |
| B3 | Power cut | Take an order, then switch the PC off at the wall | After restarting, the order is there |
| B4 | Manager approval | As a cashier, give 25% off | The approval dialog appears; the manager's PIN works; the cashier is still signed in |
| B5 | Tax check | Ask the accountant to check 5 real orders against the golden cases' method | Same tax to the cent |

All of A and B must pass before Stage 7.

## C. Results

| Developer | Date | A1-A3 | A4-A9 (POS unit) | A9-A10 (smoke) | B1 | B2 | B3 | B4 | B5 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | |
