# DineFlow handover

For Balasuriya Group, 30 December 2026, version 1.0.0.

DineFlow is ready to install. It is **not live yet**: the company must first open the accounts, fill in its own details and do the checks below.

## What is handed over

| Item | Where |
| --- | --- |
| All source code, tests and these documents | GitHub, `BalasuriyaGroupSoftwareSolution/restaurant-management-system`, branch `main` |
| Server set-up scripts | `deploy/` in the code |
| Windows till installer | Built by GitHub Actions from the code ([releases.md](releases.md)) |
| Android till app (signed) | Handed over as a file, `DineFlow-Till-0.1.0.apk` |
| Android signing key and its password | Handed over separately. **Not in the code or in these documents** |
| Documents as Word and PDF | The handover pack |

The parts of the product:

- **Cloud:** the API and database that every restaurant shares, with each restaurant's data kept apart.
- **Back office:** the website where owners and managers work, and where Balasuriya Group manages restaurants.
- **Tills:** Windows PC, any tablet's browser, or the Android app. All keep selling with no internet.
- **Screens and phones:** kitchen screens, customer display, waiter phones, self-service kiosk, online shop.

## Do these before the first restaurant

| # | Task | Who | How |
| --- | --- | --- | --- |
| 1 | Take ownership of the GitHub organisation. At least two directors as owners, two-step sign-in on | Director | GitHub > Settings |
| 2 | Put the Android signing key and password in two safe places | Director | Password manager and an offline copy. If the key is lost, installed Android tills can never be updated |
| 3 | Open the accounts: domain, DigitalOcean, Cloudflare, email sender. Use a company email address, not a person's | Director | [go-live.md](go-live.md), step 2 |
| 4 | Fill in the registered company name, number, address, phone and email | Director | [go-live.md](go-live.md), step 3 |
| 5 | Have a lawyer check the Terms, Privacy and Refund pages. The refund rules in them are drafts | Lawyer | `apps/web/src/Components/Website/Legal/policies.ts` |
| 6 | Have a tax adviser check the receipt, tax invoice, credit note and CSV, and answer the VAT and SSCL questions below | Tax adviser | [testing.md](testing.md), check 7 |
| 7 | Put DineFlow online and prove that a backup can be restored | Developer | [go-live.md](go-live.md), steps 4 and 5 |
| 8 | Buy the Windows code-signing certificate | Director, developer | [releases.md](releases.md) |
| 9 | Test for one full day on real tills, tablets and printers | Pilot restaurant | [testing.md](testing.md) |
| 10 | Set the real plan prices | Platform admin | **Platform > Plans**; the prices now are placeholders |

Tasks 1 to 6 can run side by side. Start task 8 early, because the company check can take one to two weeks.

## Running cost

| Item | USD a month, before tax |
| --- | --- |
| Server in Bangalore, 2 GiB | 12.00 |
| Weekly server backups | 2.40 |
| Managed PostgreSQL database, 1 GiB | 15.15 |
| Cloudflare R2 for photos and backups | Free up to 10 GB |
| **Total** | **29.55** |

Prices were checked in December 2026. Extra: the domain (yearly), the email sender, the code-signing certificate (yearly), and PayHere if used (LKR 3,990 a month plus 2.99% of each payment).

## What DineFlow does not do

| Not included | Why | What to do today |
| --- | --- | --- |
| Sending tax documents to IRD RAMIS | IRD has not published the technical specification | Export the CSV and file by hand |
| SSCL | Not built; needs a tax adviser's rules | Work it out outside DineFlow |
| SMS and WhatsApp | Need provider accounts and a small connector | Email campaigns work |
| Direct link to Xero or QuickBooks | Needs developer accounts | Import the journal CSV |
| Guests paying online by card | Needs a payment gateway per restaurant | Pay at the counter or on delivery |
| Card machine linked to the till | Each bank has its own specification | Type the approval number |
| Uber Eats and PickMe Food | Need partner access from those companies | Enter the orders on the till |
| iPad app in the App Store | Needs a Mac and a paid Apple account | Use the website till in Safari |

Never say that DineFlow is approved by the IRD. It is not.

## Open questions

1. **VAT on the service charge.** DineFlow gives it the same VAT as the items. This is an assumption. Keep the service charge at 0% until the tax adviser confirms it.
2. **Section 64B rules for tills.** IRD has not set them. The till prints receipts only; the cloud issues VAT tax invoices.
3. **Data location.** The server is in India. Ask the lawyer whether that is acceptable under the Personal Data Protection Act.

## Known risks

| Risk | What reduces it |
| --- | --- |
| The Android app, Bluetooth, USB printers and a tablet's second screen have only been tested with stand-ins | Day test on real devices before selling |
| The server scripts, Cloudflare R2 and PayHere have not run against real accounts | Follow [go-live.md](go-live.md) in order; each step says what to expect |
| The Windows installer is unsigned until the certificate is bought | Windows shows a warning; More info > Run anyway |
| One server: if it stops, the back office and online orders stop | Tills keep selling. Backups every night; a new server takes about an hour |

## Secrets

Real passwords and keys are only in `deploy/prod.env` on the PC that deploys, on the server, and in the company's password manager. They are never in the code, in chat or in email. When a person with access leaves, change the keys they knew ([operations.md](operations.md)).

## First 30 days

| When | Do |
| --- | --- |
| Week 1 | Tasks 1 to 6; one developer sets up a PC with [developer-setup.md](developer-setup.md) |
| Week 2 | Go live with a test restaurant; restore a backup; test tills and printers |
| Week 3 | One pilot restaurant, with VAT tax invoices still off |
| Week 4 | Fix what the pilot finds; turn on tax invoices after the tax adviser agrees; take the second restaurant |

## Sign-off

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| Handed over by | | | |
| Received for Balasuriya Group | | | |
