# Stage 9 acceptance tests: kitchen

## What Stage 9 added

- **Kitchen tickets** (till database, migration 5 `kitchen_tickets`):
  - **Send to kitchen** makes one ticket per kitchen station (the product's station set in
    the dashboard, or MAIN), in the same transaction as the order change. Only items not sent before go on it.
  - Ticket numbers are short (#1, #2...) and start again each trading day.
  - Voiding an item that was already sent, or voiding the whole order, makes a **CANCEL** ticket for that station.
  - Each ticket moves NEW, PREPARING, READY, DONE, one step at a time, with the time of each step.
    "Back" undoes a mistaken tap and clears the later time. Served tickets can be brought back.
  - Tickets travel inside the order to the cloud, so kitchen times can be reported (Stage 11).
- **Kitchen printers**: one network ESC/POS printer per station (manager: Receipt printer, then
  Kitchen ticket printers). Stations without their own use MAIN's. No prices on kitchen tickets.
  If a printer is off, the order is still sent, the cashier is told, the ticket shows "not printed"
  on the kitchen screen, and it can be reprinted.
- **Kitchen screen**: the Kitchen button on the till, or **Open on another screen** for a second
  monitor facing the kitchen. Works offline (reads the till's own database). Station filter, age
  in minutes (amber after 10, red after 20), big Start / Ready / Served buttons, notes in red.

Not in this stage: a kitchen screen on a **separate** PC or tablet talking to the till over the
restaurant network. Until then, use kitchen printers, or a second monitor on the till PC.

## A. Automated tests

```powershell
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all e2e and POS tests pass |
| A2 | One ticket per station | `kitchen.spec.ts`: rice to MAIN, tea to BAR, each on its own printer; no prices; only new items next time |
| A3 | Cancel ticket | `kitchen.spec.ts`: void after sending prints "*** CANCEL ***"; the original shows the item struck through |
| A4 | Ticket steps and times | `kitchen.spec.ts`: no skipping; back clears the time; DONE leaves the screen; times reach the outbox |
| A5 | Printer off | `kitchen.spec.ts`: order still sent, ticket "not printed", reprint works |
| A6 | Daily numbers | `kitchen.spec.ts`: numbers restart the next trading day |
| A7 | Real app | smoke test: the ticket shows on the Kitchen screen and in a second window; Start, Ready and Served work |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Stations | In the dashboard set drinks to station BAR. Set a kitchen printer for MAIN and BAR. Send an order with food and drinks | Food ticket at the kitchen printer, drinks ticket at the bar printer |
| B2 | Second monitor | Kitchen, then Open on another screen; drag it to the second monitor | Tickets appear within 3 seconds of sending |
| B3 | Void after send | Void a sent item with a manager PIN | A CANCEL ticket prints at that station |
| B4 | Printer unplugged | Unplug the kitchen printer and send an order | Cashier sees "Kitchen ticket not printed"; the screen shows it; reprint after plugging in |
| B5 | Offline | Unplug the network and use the kitchen screen | Works the same |

## C. Results

| Developer | Date | A1-A6 | A7 (smoke) | B1 | B2 | B3 | B4 | B5 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

All of A and B must pass before Stage 10.
