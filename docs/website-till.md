# Website till (tablet, no Windows computer)

A restaurant can sell with only a tablet. The website till is the same till as DineFlow POS for Windows,
running in the tablet's browser: tables, orders from waiters' phones, kiosks and the online shop, sizes and
extras, discounts, promotions, vouchers, split payment, change, refunds, voids, VAT invoice requests, reprints, shifts.

Address: `https://app.<your domain>/till/`

On Android, use the [DineFlow till app](android-till.md) if the restaurant has thermal printers, a cash drawer, or kitchen screens
that must work with no internet. It is this same till, with those added.

## Set up a tablet (manager, about 5 minutes)

1. On the tablet, open the address above in Chrome (Android) or Safari (iPad).
2. In the browser menu choose **Add to Home Screen**. From now on always open the till from that icon.
   Otherwise the browser may clear sales that have not uploaded yet.
3. In the DineFlow dashboard open **Tills**, press **Add till**, and type the pairing code on the tablet.
   Every tablet needs its own till.
4. Sign in as a manager, open **Till settings**, and choose what to print.

A tablet of 10 inches or more is best. Smaller ones show the whole till, scaled down.

## Customer display

**Till settings > Customer display** has two ways:

- **Another phone or tablet.** Press **Connect a screen** and scan the code with the other device. It needs the internet
  and follows the till within about a second. **Disconnect** ends it. Anyone with the link can see the current bill, so do not share it.
- **A second monitor on this device.** Press **Open the customer window** and move it to the other monitor. It works
  without the internet, and must be opened again after the till restarts.

It shows the items, the total and the change. It never shows the customer's name, phone, address or staff notes.
If the till goes quiet, the bill is taken off the screen.

## What is different from the Windows till

| | Windows till | Website till |
| --- | --- | --- |
| Receipt printer | Prints by itself | Opens the tablet's print window each time; the printer must be set up on the tablet |
| Cash drawer | Opens by itself | Open it by hand |
| Kitchen screens | Shop Wi-Fi or internet | Internet, or the **Kitchen** page on the till itself |
| No internet | Keeps selling | Keeps selling after it has been opened once online |
| Nobody uses it | Stays signed in | Signs out after 10 minutes; open orders stay |
| Updates | Downloads an installer | With the website, when the till is free |

- One till per browser. A second tab says that the till is already open.
- Never clear the browser's data while **changes are waiting to upload**. Those sales exist only on the tablet.
- Kitchen screens need a plan with the kitchen display.
- A tablet that used the first website cashier (`/cashier`) keeps its till, receipt numbers and unsent sales. A shift
  that was open there is not moved: open a new one.

## Security

To sign in with no internet, the tablet keeps the staff PIN hashes. (The first website cashier never did, so it could not
sign in during an outage.) They are sealed with a key that the browser uses but never gives out, and five wrong PINs lock
the person out for a while, as on Windows. Someone holding an unlocked tablet can still use the till like any cashier, so
set a screen lock, and use **Report lost or stolen** on the Tills page if one goes missing.

## For developers

- `apps/web/till` builds into `dist-portal/till`. `till-plugin.ts` swaps the few parts of `apps/pos` that need Windows
  (SQLite, files, network, printers); everything else is the Windows till's own code, so fixes reach both.
- The till runs in a worker with SQLite in the browser's private files. It needs HTTPS (or `localhost`).
- `pnpm --filter @dineflow/web dev-till`, next to `dev:web`, serves it on http://localhost:4000/till/.
- `pnpm --filter @dineflow/web test` runs the Windows till's tests on the browser storage.
- `pnpm --filter @dineflow/web test:till:browser` sells in a real browser against a local API (see the top of `till/test/browser.mjs`).
- A phone's customer display goes through `apps/api/src/customer-display` (one new table, `customer_display`).
