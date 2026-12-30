# DineFlow 1.0.0

30 December 2026. The first complete version, made from all earlier branches.

| Part | Version |
| --- | --- |
| Cloud, back office, website | This commit |
| Windows till | 1.0.0 |
| Website till | 1.0.0-web |
| Android till app | 0.1.0 |
| Database | PostgreSQL 17, 55 migrations, run by themselves |

## New since the 14 December version

- **Till on tablets.** The full till runs in a tablet's browser and keeps selling with no internet.
- **Android till app.** Prints without a print window, opens the cash drawer, one printer per kitchen station, Sinhala and Tamil, screens over the shop Wi-Fi.
- **Customer display.** On a second monitor, another tablet or a phone.
- **Split and join bills.** Move chosen items to a new bill, or bring two bills together.
- **Service charge** per branch, 0% at the start.
- **Sold out button** on the till, for the whole branch.
- **Waiter orders** can go to the kitchen by themselves.
- **PayHere** for restaurants' DineFlow subscriptions (needs a merchant account).
- **Terms, Privacy and Refund pages**, and the company's details on the website.
- **One-server set-up:** two scripts, automatic HTTPS, Cloudflare R2 for files, and a download folder for the till installers.

## Fixed

- The nightly cloud backup always failed.
- The API did not start without Google, Facebook and GitHub keys. They are now optional.
- Waiter and online orders accepted on the till did not print in the kitchen.
- Two very quick taps on the till could start two bills instead of one.
- The kitchen printer tries a failed ticket again for 30 minutes.

## Upgrading from an earlier version

1. Take a backup, deploy the cloud, then update the tills.
2. Update every till of a branch before setting a service charge above 0%.
3. A Windows till installed before 13 December for "all users" needs one new installation by hand ([guide](guides/pos-auto-update.md)).
4. The old `/cashier` page is replaced by `/till/`. A paired tablet keeps its till, receipt numbers and unsent sales, but not an open shift.

## Known limits

Listed in [handover.md](handover.md): RAMIS, SSCL, SMS, WhatsApp, direct accounting links, online cards for guests, delivery platforms.
