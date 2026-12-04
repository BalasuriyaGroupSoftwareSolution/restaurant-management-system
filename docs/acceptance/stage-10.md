# Stage 10 acceptance tests: tax documents in the cloud, and RAMIS (stub)

## What Stage 10 added

The till still issues **receipts only**. VAT tax invoices, credit notes and invoices with a
customer's name are issued by **DineFlow Cloud**, numbered there, and filed with the tax authority
from there. Nothing here claims IRD approval; open IRD questions are listed in the IRD research doc
and in `packages/tax-country-lk/src/documents.ts` (`sources`).

- **Country rules** (`packages/tax-core/src/documents.ts`, `packages/tax-country-lk/src/documents.ts`):
  - Serial `YYMMM_QQQQ_XXXXX` (Gazette 2481/22, 4.1a): YY and MMM from the issue date in the branch's
    time zone, QQQQ = the branch's invoice series code, XXXXX continuous, never restarts (Q8 open),
    at most 40 characters. Checked before a number is used.
  - Credit notes have their own series (`QQQQ` + `CN`, e.g. `26DEC_BR03CN_00001`).
  - Invoices with a customer's name for buyers who are not VAT-registered ("commercial invoice", Q3 open)
    are numbered `CI-BR03-000001`, are marked "This is not a tax invoice." and are not filed.
  - TIN: 9 digits. Dates printed MM/DD/YYYY. Only standard and zero-rated lines go on a tax
    invoice; exempt items of the same sale are listed separately.
- **Cloud** (`apps/api/src/tax-documents/`, migration `AddTaxDocuments`):
  - `tax_document`: issued documents. A **database trigger refuses any UPDATE or DELETE**, so an issued
    document can never change. Supplier and buyer details are copied in.
  - `document_counter`: one counter per branch and series, taken inside the same transaction that saves
    the document (row lock), so numbers are unique and have no gaps.
  - `invoice_request`: the customer's request. From a till it is saved in the **same transaction as
    the order** when it arrives. Issued once the order is PAID; cancelled if the sale is voided first.
    Blocked (with the reason) when it cannot be issued: TIN wrong, company not VAT-registered in its
    tax profile, till totals differ from the cloud's, nothing in the sale is subject to VAT.
  - Refund of a sale that has a tax invoice: a **credit note** for the whole invoice is issued automatically.
    A manager can also issue one from the dashboard (with a reason). Never twice for one invoice.
  - `ramis_transmission`: the filing outbox. A document is sent as soon as it is issued; if the link fails it
    stays **PENDING** and is retried (1, 2, 4 ... minutes, at most hourly). A failure is never counted as accepted.
  - `ramis_exception`: the **exception register**: link outages (start, end, documents), rejections
    (closed when a credit note corrects the invoice), and manual filings (reference and who confirmed).
  - **RAMIS link: stub.** IRD has not published the Web API specification, so `RAMIS_ADAPTER=stub`
    (the default) sends nothing: documents wait for **manual filing**. Export them as CSV (DineFlow's
    own layout, not IRD's template), file them by CSV upload or the e-Service, then record the
    reference with **Mark as filed**. `RAMIS_ADAPTER=fake` is a test double for tests and demos; the API
    refuses to start with it when `NODE_ENV=production`.
  - Endpoints: `GET /sync/documents?posOrderId=` (till), `GET /branches/:id/tax-documents`,
    `GET /branches/:id/invoice-requests`, `POST /branches/:id/orders/:posOrderId/invoice-request`
    (customer asks later), `POST /invoice-requests/:id/retry`, `GET /tax-documents/:id`,
    `POST /tax-documents/:id/credit-note`, `GET /tax-filing/summary`, `GET /tax-filing/exceptions`,
    `GET /tax-filing/export.csv`, `POST /tax-filing/filed-manually`, `POST /tax-filing/send-now`.
- **Till** (migration 6): **Tax invoice** in the payment window takes the TIN (checked: 9 digits), name
  and address and saves them with the order. When paid, the till sends the sale and waits up to
  10 seconds for the cloud's tax invoice, then prints it (a reprint says **COPY ONLY**). If the cloud
  does not answer (offline), the sale still completes and the receipt says **TAX INVOICE TO FOLLOW**;
  the cloud issues it when the sale arrives. Issued documents are kept on the till for reprints.
- **Dashboard**: **Tax invoices** page: filing status and link, waiting requests with their age
  (warning after 3 days, "act now" after 7, the legal limit is 28), issued documents, credit notes,
  CSV export and Mark as filed.

### Set-up for developers

After pulling this branch, run the API once so the new migration runs (`pnpm --filter @dineflow/api start:dev`,
or `pnpm --filter @dineflow/api migration:run`). Add to `apps/api/.env` if you want to try filing with the test double:

```
RAMIS_ADAPTER=fake
```

Leave it out (or `stub`) everywhere else. Never set `fake` in production.

## A. Automated tests

```powershell
pnpm --filter @dineflow/tax-country-lk test
$env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos test:smoke
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all earlier e2e and POS tests pass |
| A2 | Serial format | `lk.spec.ts`: `26JUL_BR03_00001`; credit notes `..._BR03CN_...`; bad numbers refused; 40-character limit |
| A3 | Issued from a till sale | `tax-documents.e2e-spec.ts`: paid sale with a request gets TAX INVOICE `YYMMM_TC1_00001`, supplier TIN from the tax profile, MM/DD/YYYY dates, VAT split per line; sending the order again does not issue twice |
| A4 | Waits until paid | e2e: request on an open order waits; issued when the paid version arrives |
| A5 | No gaps, no duplicates | e2e: 6 invoices issued at the same moment get numbers 3 to 8, continuous |
| A6 | Blocked with a reason | e2e: wrong TIN, or till totals that differ, are blocked and shown |
| A7 | Exempt items | e2e: exempt water listed separately, not in the VAT total |
| A8 | Commercial invoice | e2e and POS: `CI-TC1-000001`, "This is not a tax invoice.", not filed |
| A9 | Refund and void | e2e: refund issues a credit note for the invoice; void before issue cancels the request |
| A10 | Cannot be changed | e2e: UPDATE or DELETE on `tax_document` in SQL is refused |
| A11 | Outage | e2e: RAMIS not answering keeps the document PENDING, opens an outage in the register; the retry sends it and closes the outage |
| A12 | Rejection | e2e: rejected document recorded; credit note closes it; a second credit note is refused |
| A13 | Manual filing | e2e: CSV export has the waiting document; Mark as filed records the reference and who confirmed it |
| A14 | Tenants apart | e2e: another tenant cannot see the documents |
| A15 | Till | `invoices.spec.ts`: TIN check; online the tax invoice prints (drawer opens for cash), reprint says COPY ONLY; offline the receipt says TAX INVOICE TO FOLLOW and the invoice prints after reconnecting; blocked request shown to the cashier |
| A16 | Real app | smoke test: wrong TIN refused on screen, request saved, the cloud's tax invoice printed, receipt reprint marked not a tax invoice |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Tax invoice online | Till online. Order, Pay, **Tax invoice**, TIN 9 digits, name, address, Save, take cash | A TAX INVOICE prints with the branch code in its number; the dashboard **Tax invoices** page lists it |
| B2 | Offline | Unplug the network. Same as B1 | Sale completes; receipt says TAX INVOICE TO FOLLOW. Plug in: within a minute the dashboard shows the tax invoice issued |
| B3 | Customer comes back | In the dashboard (API) post an invoice request for a paid receipt | Invoice issued; a second request for the same sale is refused |
| B4 | Credit note | Dashboard: Credit note on an invoice, with a reason | Credit note `...CN_00001` listed for that invoice; no second credit note offered |
| B5 | Refund | Refund on the till a sale that has a tax invoice | Credit note issued automatically |
| B6 | Not VAT-registered | Set the tax profile to not VAT-registered and request a tax invoice | Request shows Blocked with the reason; set it back and **Try again** issues it |
| B7 | Manual filing | With the default stub link: Export waiting documents (CSV), then Mark as filed with a reference | Documents show "Filed manually"; the reference is in the exception register (`GET /tax-filing/exceptions`) |
| B8 | Tax adviser | Show the printed tax invoice, credit note and CSV to the tax adviser | Adviser's comments recorded. Do not turn on VAT tax invoices for customers before this |

## C. Results

| Developer | Date | A1-A15 | A16 (smoke) | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | | |

All of A and B1-B7 must pass before Stage 11. B8 must be done before go-live.
