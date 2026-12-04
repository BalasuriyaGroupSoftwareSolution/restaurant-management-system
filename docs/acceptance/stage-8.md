# Stage 8 acceptance tests: payments, shifts and receipts

## What Stage 8 added

- **Shifts** (one cash drawer session per till): open with a float, cash in, cash out, open
  drawer without a sale (needs `drawer.open_no_sale` or a manager PIN), X report while open,
  close with the counted cash. Any difference must have a note. The Z report prints on close.
  Payments need an open shift. Open orders carry over to the next shift.
- **Payments** (split bills allowed):
  - **Cash**: quick amounts or the amount received; change shown in large type.
  - **Card machine**: the bank's own terminal. The cashier charges the card there, then types
    the approval code from its slip (4 to 12 letters or digits) and optionally the last 4 digits.
    DineFlow only records it.
  - **Card (provider)**: only when a card provider is connected (none is yet: choosing one is a
    business decision). It needs the internet; offline the screen says to use the card machine
    or cash. The payment is saved as PENDING **before** the request goes out, and becomes
    APPROVED only when the provider says so. No answer stays PENDING: the till blocks another
    payment and the shift close until "check again" gets the provider's answer.
- **Refunds**: full refund of a paid order with `refund.issue` or a manager PIN. Recorded as
  negative payments in the current shift. Provider card payments must be refunded on the provider's portal.
- **Receipts**: business name, branch, address, phone (from the cloud), receipt number, items,
  discounts, **TOTAL LKR (incl. VAT)**, payments, change, and the country pack's notice. For Sri
  Lanka: "This is not a tax invoice." (VAT Act s.20(6)(a)). VAT is not shown separately (open
  IRD question Q4). Reprints say COPY. VAT tax invoices come from the cloud in Stage 10.
- **Printers** (manager: Receipt printer):
  - Network ESC/POS thermal printer (IP, port 9100, 80 or 58 mm). Cash payments open the drawer.
  - Windows printer (USB printers, and menus in Sinhala or Tamil, which ESC/POS text mode cannot print).
  - A failed print never undoes a sale; reprint from the Paid list.
- **Cloud**: orders arrive with their payments (`paidAt` column); shifts arrive as `shift.*`
  events into `till_shift` (migration `AddPaymentsAndShifts`). Dashboard: the Orders page also lists till shifts with the cash difference.

## A. Automated tests

```powershell
pnpm --filter @dineflow/api test:e2e
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all e2e and POS tests pass |
| A2 | Schema | `migration:generate ...Check` says "No changes"; revert then run works |
| A3 | Cash | `payments.spec.ts`: no shift, no payment; change correct; order locked once paid |
| A4 | Receipt content | `payments.spec.ts`: header, items, total incl. VAT, change, "This is not a tax invoice.", drawer pulse; reprint says COPY without the drawer |
| A5 | Split bill | `payments.spec.ts`: card machine + cash; approval code checked |
| A6 | Provider card never approved without an answer | `payments.spec.ts`: offline refused; no answer stays PENDING (saved before the charge); blocks another payment and the shift close; check again approves; declined leaves it open |
| A7 | Refund | `payments.spec.ts`: needs a manager; negative cash; shift totals |
| A8 | Shift | `payments.spec.ts`: float, sales by method, cash out, no-sale approval, close with difference and note, Z report, outbox events |
| A9 | ESC/POS | `payments.spec.ts`: row layout, wrapping, unknown letters as ? |
| A10 | Cloud | sync-push e2e: paid order with payments, closed shift, shift from another till refused, bad payment refused, receipt header in the menu feed |
| A11 | Real app | smoke test: shift opened, cash payment with LKR 1,100.00 change, receipt received by a network printer, drawer pulse |

## B. Manual tests (Windows till with real hardware)

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Network printer | Manager: Receipt printer, Network, the printer's IP, Print test | Test page prints |
| B2 | Cash sale | Open a shift (float 5,000), sell an item for cash | Receipt prints, drawer opens, change shown |
| B3 | Card machine | Charge on the bank terminal, enter its approval code | Receipt shows the approval code |
| B4 | USB printer | Receipt printer: Windows printer; print a receipt with a Sinhala item name | Sinhala prints correctly |
| B5 | Shift close | Count the drawer, enter it, close | Z report prints; any difference needs a note; dashboard shows the shift |
| B6 | Refund | Refund a paid order with a manager PIN | Order shows REFUNDED; the shift's expected cash goes down |
| B7 | Unplugged | Network unplugged: take cash and card-machine payments | Both work offline; uploaded when back online |

## C. Results

| Developer | Date | A1-A2 | A3-A9 (POS) | A10 (API) | A11 (smoke) | B1 | B2 | B3 | B4 | B5 | B6 | B7 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | | | |

All of A and B must pass before Stage 9.
