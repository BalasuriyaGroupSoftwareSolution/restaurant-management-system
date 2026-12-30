# Testing

## Results for version 1.0.0

Run on 30 December 2026 on the final code. All passed.

| Test | What it covers | Result |
| --- | --- | --- |
| API unit tests | Rules, jobs, payments, backups | 256 passed |
| API end-to-end | Real requests with a real PostgreSQL database, in 39 files | 216 passed |
| Windows till unit tests | Orders, tax, payments, shifts, sync, printing, split and join | 174 passed |
| Website till | The same till tests on a browser database, and its own | 122 passed, 1 skipped (only makes sense on Windows) |
| Shared engines | Tax with worked Sri Lanka examples, promotions, points, vouchers | 119 passed |
| Windows till, real app | Pairs, sells, loses power and network, prints, updates, at 1024 × 768 | 57 checks passed |
| Website till, real Chrome | Sells, no internet, restart, split and join, refund, shift | 16 checks passed |
| Android till page, with a stand-in for the app | Printers, cash drawer, kitchen stations, screens on Wi-Fi | 22 checks passed |

The Windows till app was run on Linux here. GitHub's CI runs it on Windows, and also builds the server image. Check that CI is green on `main` before going live.

## Not tested yet

- A real tablet, thermal printer, cash drawer, Bluetooth, USB or built-in second screen.
- The set-up and deploy scripts against a real server and database.
- Cloudflare R2 and PayHere with real accounts.
- Many restaurants at the same time (load).

## Checks to do by hand before opening

On a real Windows till and a real tablet, each with a printer. Write pass or fail, a name and a date.

| # | Check | Windows | Tablet | By, date |
| --- | --- | --- | --- | --- |
| 1 | Install, pair and sign in. Five wrong PINs lock the person out | | | |
| 2 | Unplug the internet. Take 20 orders of each kind with payments, discounts, voids and a manager PIN. Print receipts | | | |
| 3 | Switch the device off in the middle of a sale. Nothing is lost | | | |
| 4 | Reconnect. All orders reach the cloud once, and the reports match the shift report | | | |
| 5 | Kitchen tickets print at each station; the kitchen screen works with the internet off | | | |
| 6 | Split a bill, join two bills, and take two payments on one bill | | | |
| 7 | Ask for a tax invoice; refund it and issue a credit note; export the CSV. **The tax adviser checks all three** | | | |
| 8 | Use a voucher offline; sell a gift voucher; earn and use points | | | |
| 9 | Customer display shows the items, total and change | | | |
| 10 | Orders from the online shop, kiosk and waiter phone reach the till | | | |
| 11 | Suspend the restaurant: the till keeps selling. Reactivate: everything uploads | | | |
| 12 | Publish a till update to 100%. A free till installs it by itself | | not needed | |
| 13 | A backup is restored into a test database | | | |
| 14 | Emails arrive: confirm sign-up, reset password, reminder | | | |

## Run the tests

See [developer-setup.md](developer-setup.md), part 4. A change may be merged only when CI is green, and never by skipping or deleting a test.
