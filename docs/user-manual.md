# DineFlow user manual

For restaurant owners, managers, cashiers, kitchen staff and the Balasuriya Group support team.

## About DineFlow

DineFlow has three places where people work:

| Place | Who | How to open it |
| --- | --- | --- |
| Back office | Owner, admin, manager, accountant; Balasuriya Group admins (Platform area) | In a web browser, at the back office address you were given (for example app.<your domain>) |
| Till (DineFlow POS) | Cashier, waiter, manager | On Windows: the DineFlow POS app. On an Android tablet: the DineFlow Till app. On any other tablet: `https://app.<your domain>/till/` in the browser |
| Kitchen screen | Kitchen staff | A till in Kitchen mode, or a screen on the shop Wi-Fi connected to the branch hub till |

Customers also use public pages: the online store, order tracking, the self-service kiosk, the table booking page, and the feedback form from the receipt QR code.

> **Note:** Receipts from the till are not VAT tax invoices. A customer who needs a VAT tax invoice asks the cashier, and DineFlow Cloud issues it. DineFlow is not IRD-approved software; tax documents are filed with IRD manually until RAMIS is connected.

![Who does what in DineFlow](diagrams/png/11-use-cases.png)

## Roles and what they can do

| Role | Default rights | Largest discount without a manager |
| --- | --- | --- |
| Owner | Everything, including buying add-ons and billing | 100 % |
| Admin | Everything except buying add-ons | 100 % |
| Manager | Everything except restaurant settings, add-ons, customer export, audit log and corporate settlements | 100 % |
| Accountant | Reports, audit log, voucher money and reports, corporate settlements, see add-ons | 0 % |
| Cashier | Take orders, void before sending, discounts, payments, open and close shifts, ask for tax invoices, redeem and sell vouchers | 10 % |
| Waiter | Take orders, void before sending | 0 % |
| Kitchen | Start, ready and bump kitchen tickets | 0 % |

The owner can change every role except Owner in **Business > Roles & permissions**. Changes are recorded in the audit log, and tills pick them up at their next check-in.

## Getting started (owner)

1. **Sign up** on the DineFlow website with your email (or Google, Facebook, GitHub) and confirm the email. You get a 14-day trial.
2. Choose your restaurant and branch in the **top bar**. Every page uses that choice.
3. **Business > Restaurant setup**: restaurant name, tax details (VAT number if registered), and a branch with its **invoice series code** (1 to 15 letters or digits; it becomes the QQQQ part of tax invoice numbers).
4. **Business > Staff & PINs**: add staff with a role and a 4-to-8-digit PIN. Give yourself a PIN too (Change PIN on your row).
5. **Menu & stock > Menu**: categories, then products with prices, sizes, extras, tax category, kitchen station and photo.
6. **Sell > Tills > Add till**: the page shows the cloud address and an 8-character pairing code.
7. On the till, type the code on **Set up this till** (the Windows till also asks for the cloud address), then sign in with a PIN and sell. Tablets: see [website till](guides/website-till.md) and [Android app](guides/android-till.md).

## The back office

The left sidebar groups the pages. You only see pages that your role and your plan allow; a locked module shows what it does and how to add it.

| Group | Pages | Use it to |
| --- | --- | --- |
| Dashboard | Dashboard | See today, yesterday, 7 or 30 days: sales, orders, average bill, alerts, best sellers, payment mix, recent orders, till status |
| Sell | Orders, Tills, Tables, Reservations, Online orders, Delivery, Catering, Meal plans | Follow orders from every channel, pair tills, draw floor plans, take bookings, run delivery, catering and meal plans |
| Customers | Customer dashboard, All customers, Customer groups, Loyalty points | Know your guests, group them, run loyalty |
| Promotions | Dashboard, All promotions, Create, Offer suggestions, Coupons, Marketing | Discounts, happy hours, combos, coupons; email campaigns to customers who agreed |
| Vouchers | Campaigns, Voucher uses, Corporate, Reports | Discount and gift vouchers, print sheets with QR codes, corporate accounts and settlements |
| Menu & stock | Menu, Stock, Purchasing, Food cost, Finance, Kitchen | Menu, stock counts and deliveries, suppliers and purchase orders, dish cost and waste, cash book and profit, kitchen stations |
| Reports & tax | Sales reports, Analytics, Guest feedback, Market insights, Ask DineFlow, Tax invoices | Reports, trends, feedback, questions in plain words, VAT tax invoices and filing |
| Business | Restaurant setup, Staff & PINs, Roles & permissions, Staff time, Franchise, Billing, Modules & Add-ons | Set up the business, staff and attendance, franchise, your subscription and add-ons |

### Daily routine for the owner or manager

| When | Page | What to check |
| --- | --- | --- |
| Morning | Dashboard | Yesterday's sales, and that every till has uploaded |
| During the day | Orders | Orders arrive within a minute when the till is online |
| When a customer asks for a VAT invoice | Reports & tax > Tax invoices | Requests are issued automatically once the order reaches the cloud. Fix any Blocked request (missing details) and press Retry. The law allows up to 28 days after the sale |
| End of day | Sales reports | Sales, tax, refunds, voids by day, hour, channel and payment; top items; kitchen times. These are management figures, not a VAT return |
| Weekly | Stock, Purchasing | Deliveries, waste, corrections, stock counts, purchase orders |
| Monthly | Tax invoices | Download the CSV and file with IRD (e-Service), then mark the documents Filed manually |
| When the bill is due | Billing | Your plan, next payment date, bank details, past payments |

### Tax invoices

- Each branch has one sequence: YYMMM_QQQQ_XXXXX (for example 26DEC_COL1_00042). Numbers are never reused.
- **Waiting**: the order has not reached the cloud yet. **Issued**: done; print or email it. **Blocked**: something is missing or the 28 days have passed; the reason is shown.
- Refund of an invoiced sale: issue a **credit note** from the document.
- Filing: **Export CSV**, file it in the IRD e-Service, then **Mark filed manually**.

### Vouchers and loyalty

- Create a campaign (discount or gift), choose branches and dates, generate codes, then **Print sheet** (QR and barcode) or **Export CSV**.
- Gift vouchers can be sold on the till or in the back office. The money is owed to the customer until it is used, so it is not counted as a sale.
- Corporate: add the company, an agreement (prepaid, postpaid, allowance or allocation), employees and allocations; settlements are drafted, issued and marked paid by an accountant.
- Loyalty: customers earn points on every bill and use them as a discount; tiers, bonus rules and rewards depend on your plan. Large manual point changes need a second person to approve.

### Ask DineFlow

Type a question such as "Which dishes sold less this week than last week?". DineFlow answers from your own sales and stock data and never changes anything. It needs to be switched on by Balasuriya Group.

## The till (cashier)

### Start of day

1. Choose your name and type your PIN. Use **Clock in** on the sign-in screen if your restaurant records attendance.
2. **Shift > Open shift** and count the opening cash (float).

### Taking an order

1. Each order starts as a walk-in; choose **Dine in** (table, guests), **Takeaway** or **Delivery** if needed. The till remembers the last type.
2. Tap a category or search, tap items. Choose sizes and extras in the dialog; add notes.
3. Optional: **Customer / details**, type a phone number to find the customer (loyalty points, offers). **Register / update customer** saves them for all tills.
4. **Send to kitchen**. After sending, a line can only be voided, not changed. Voiding after sending needs a manager PIN.

### Taking payment

1. **Pay**: cash (the till shows change), card on the bank's own machine (type the approval number), voucher (scan the QR or type the code), loyalty points, or several of these.
2. The receipt prints. If printing fails, the sale is still saved: **Reprint** later.
3. If the customer needs a VAT tax invoice, press **Tax invoice**, enter the buyer's name, address and VAT number. The cloud issues it; the customer can get it by email or from the restaurant.

### Splitting and joining bills

Open the order, then:

- **Split bill** moves the items you choose to a new bill on the same table. Use it when guests pay for what they ate. Items already in the kitchen are not sent again.
- **Join bills** brings everything from another open bill onto this one and closes the other. Both must be the same kind of order (for example both dine-in).
- To share one bill in equal parts, do not split it: take several payments on the **Pay** screen.

A bill that is partly paid, or has a fixed-amount discount, cannot be split or joined. Finish the payment, or remove the discount first. A bill with points, coupons or a discount cannot be joined into another one until they are removed.

### Sold out

**Sold out** takes an item off every till, waiter phone, kiosk and the online shop of the branch at once, and puts it back the same way. It needs the internet.

### Customer display

A second screen shows the customer the items, the total and the change while you sell. A manager turns it on in **Till settings**. See [customer display](guides/customer-display.md).

### Service charge

The owner sets it for each branch in **Restaurant setup > Branches > Change**. It is 0% until then. The till adds it by itself after discounts. See [service charge](guides/service-charge.md).

### Manager approvals

Voids after sending, refunds, price changes and discounts above your limit ask for a manager. The manager types their PIN on your screen; you stay signed in. Each approval is recorded.

### End of shift

1. **Shift > Close**, count the cash by note and coin, print the Z-report.
2. Clock out on the sign-in screen.

### When the internet is down

The header shows **Offline**. Keep selling: orders, payments, receipts, kitchen tickets and shifts all work. Everything uploads by itself when the internet returns; **Connect now** retries at once. Vouchers work offline within limits; gift voucher sales need the internet. **Never uninstall or wipe a till that has unsent sales.**

### Orders from other channels

Online store, kiosk and waiter phone orders appear on the till in **Incoming**. Accept them to send them to the kitchen, and take the payment. A manager can tick **Send waiters' orders to the kitchen by themselves**; a waiter's next order for a table then goes on that table's open bill.

### Updates

Tablets update with the website when the till is free. On Windows, when a new version is ready the till installs it by itself when it is free (no open order, idle for 15 minutes, shift closed or between 2 and 5 am). A manager can press **Install now** or **Postpone** (up to 3 days). Sales and pairing are kept.

## The kitchen

1. Open **Kitchen** on a till in the kitchen, or open the kitchen screen page on a tablet connected to the branch hub.
2. New tickets appear under **New**. Tap **Start** when cooking begins, **Ready** when the plate is up, **Served** (bump) when it has left.
3. Tickets can also print on the station's printer. Targets per station show late tickets in colour.

## Waiter phone and kiosk

- The manager connects each phone or kiosk once with a link from the back office.
- Waiters sign in with their PIN, choose a table and send the order; it reaches the tills and the kitchen.
- Kiosk guests order and pay at the till or as set up by the restaurant. Both keep working offline and send orders when the internet returns.

## Balasuriya Group: Platform area

| Page | What to do |
| --- | --- |
| Restaurants | Every morning: who is on trial, who is past due, each restaurant's last upload. Create restaurants in invite mode. Record a payment when money arrives (amount, months, bank reference, your own invoice number). Suspend or reactivate. |
| Plans | Prices in LKR, limits (branches, tills) and what is included for Starter, Professional and Enterprise. |
| Modules | Feature keys, add-on availability, prices and trial days. |
| Add-on requests | Approve, grant or start a trial for a restaurant's request. |
| Platform admins | SUPER and SUPPORT staff. |
| Backups | Check last night's backup (01:00); download; run one now. |
| POS updates | Add a release (installer URL and SHA-512), set rollout %, pause if a problem is reported. |

Non-payment: the daily check (00:30) moves a restaurant to Past due, then Suspended after 7 days. Suspended means the back office is locked except Billing and the tills keep selling but hold their uploads. Nothing is deleted. **Reactivate** releases everything.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Till says Offline | Keep selling. Check the shop internet. Press Connect now when it is back. |
| Till says 'Uploads paused' or 403 | The restaurant is suspended. The owner pays and Balasuriya Group reactivates it; uploads then continue. |
| Wrong PIN, locked out | Wait for the lock time, or a manager resets the PIN in Staff & PINs (the till receives it at check-in). |
| Receipt did not print | Check paper and cable; Reprint from the order. The sale is safe. |
| Tax invoice is Blocked | Open it, read the reason, fix the buyer or order details, press Retry. Watch the 28-day limit. |
| Kitchen screen shows nothing | Check that the hub till is on and on the same Wi-Fi; otherwise the screen uses the cloud relay when the internet works. |
| A till was lost or stolen | In Sell > Tills, set the till to Lost. Its secret stops working; pair a new till. |
| An order was rejected by the cloud | Shown to managers on the till with the reason; contact support with the order number. |
