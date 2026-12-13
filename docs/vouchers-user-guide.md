# Vouchers and corporate benefits: user guide

For restaurant owners, managers, accountants and cashiers. For the design see
[vouchers-and-corporate-benefits.md](vouchers-and-corporate-benefits.md). For
the test steps see [acceptance/vouchers.md](acceptance/vouchers.md).

> **Money and tax.** DineFlow keeps gift voucher value, discounts and company
> prepaid money apart so your accountant can book them. Selling a gift voucher
> is not a sale. The money is owed to the customer until the voucher is used.
> Company prepaid money is held for the company. How these are taxed and
> booked is your accountant's decision. DineFlow does not decide it, and its
> voucher reports are not approved tax documents.

## Which plan has what

| Plan | Vouchers |
| --- | --- |
| Starter | None (you can ask for an add-on on the Modules page) |
| Business | Normal, discount and gift vouchers; making many at once; CSV and printing |
| Chain | Everything in Business, plus corporate agreements, employee allowances, day and branch reports, and vouchers across branches |

## Kinds of voucher

- **Gift (has a value):** for example 5,000. It pays part or all of a bill, and the rest stays on the voucher if the campaign allows part use. Its value is owed to the customer until it is used.
- **Discount:** gives the discount of a promotion you choose (for example 10% off). It reduces the bill and is not a payment.
- **Company and employee vouchers:** gift vouchers paid for by a company under an agreement (see Corporate below).

## Owner or manager: make vouchers

1. Go to **Vouchers > Voucher campaigns** and click **New campaign**.
2. Choose the kind, the value (or the promotion for a discount), dates, branches and minimum bill.
3. Choose what tills may do when the internet is down:
   - **Online only:** the till must reach Cloud. This is the default for paid gift vouchers.
   - **Limited:** the till may take up to an amount you set, once per till.
   - Paid vouchers cannot be set to trust the till without limits.
4. Click **Start**. Tills see the campaign after their next check-in or menu update.
5. To make vouchers:
   - **Issue one:** for one customer. The new code is shown with a link to print it.
   - **Make many:** for example 500 codes in a batch. You can export the batch as a CSV or print it. The CSV and the print are written to the audit log because they contain live codes.
6. **Print** opens a sheet with one card per voucher. Each card has a QR code and a barcode. Print it with Ctrl+P.
7. On a voucher's row you can **Cancel** it (give a reason) or **Correct balance** (give a reason). Every change is kept in the voucher's history.

## Cashier: take a voucher on the till

1. Ring up the bill and press **Pay**, then open the **Voucher** tab.
2. Scan the QR code or barcode, or type the code and press Enter. Case, spaces and dashes don't matter.
3. The till shows what the voucher pays and what is left on it. For a gift voucher you can take less than the full amount.
4. Press **Take voucher** and take the rest of the bill as cash or card.
5. If the till says **"Ask a manager"** (for example the bill is below the minimum), a manager picks their name, types their PIN and gives a reason.
6. A discount voucher goes in as a coupon (the till tells you so).
7. The receipt shows only the last 4 characters of the code.

When the internet is down:

- **Online only** vouchers are refused.
- **Limited** vouchers take up to the limit.
- Everything is checked again when the till reconnects.

If two tills used the same voucher while offline, the earlier one counts. The later one appears under **Voucher uses** for a manager to decide on. A voucher's balance never goes below 0.

A refund or void on the till gives the voucher's value back.

## Cashier: sell a gift voucher on the till

First a manager turns it on in Cloud: **Vouchers > New campaign**, type
"Gift / money voucher", used for "Gift" or "General", who pays "The customer
buys it", then tick **Sell these vouchers on the till**. The campaign must be
**Active**. Only gift vouchers the customer pays for can be sold on the till.

1. The till must be online, and a shift must be open.
2. Press **Shift**, then **Gift vouchers**.
3. Choose the voucher. A voucher with a fixed value (for example 5,000) sells only at that value; an "any amount" one lets you type the amount.
4. Type who it is for if the customer wants (optional), choose **Cash** or **Card machine**, take the money, then press **Sell and print**.
5. The slip prints with the full code, a QR code text, the value and the end date. It says "This is not a tax invoice". Cash opens the drawer. The code is also shown once on screen: if the slip did not print, write it down for the customer now. The till keeps only the last 4 characters.
6. If the till says the sale was **not confirmed** (the internet dropped), do not hand over a voucher. Press **Try again** (it never sells twice), or **Cancel this sale** and give the money back. DineFlow Cloud is told at the next sync.

Taking a sale back (same shift, voucher not used yet): in **Gift vouchers**,
press **Take back** on the sale, give a reason, and a manager approves with
their PIN (a manager can do it alone). Give the money back: the drawer opens
for cash. A voucher that has already been used cannot be taken back on the
till; a manager deals with it in Cloud.

The money is owed to the customer, not a sale. The shift shows **Gift vouchers
sold (not sales)** with cash and card amounts. Cash from vouchers is counted
in **Cash expected**, and the X and Z reports print the same line. Cloud's
**Voucher reports** shows vouchers sold on tills by cash and card, and how
many were taken back.

## Manager: voucher uses that need a decision

Go to **Vouchers > Voucher uses**, tab **Needs a decision**. For each use, choose one of:

- **Absorb:** the restaurant takes the loss.
- **Bill the company:** for a company voucher.
- **Staff follow-up:** add a note.

## Corporate (Chain plan)

1. Go to **Vouchers > Corporate > Add company**. Enter the name, contact details, TIN and credit limit.
2. On the company page, click **New agreement** and choose how the company pays:
   - **Prepaid:** the company pays in first. Uses draw the money down.
   - **Pay later:** a statement bills what employees used (or the full value of each voucher, if you choose that).
   - **Monthly allowance:** each active employee gets a voucher every month. Unused value ends with the month unless you choose to carry it over.
   - **Employee amounts:** you give chosen employees an amount once.
3. Before the agreement can start, an owner or accountant opens it and clicks **Mark rules as checked**. Changing a money rule later needs a new check.
4. Make a voucher campaign used for "A company's employees", then choose the agreement.
5. Employees: **Add** them one by one or **Import CSV** with the columns employee number, name, phone and email. **Erase personal details** removes the name and contact details but keeps the amounts.
6. Monthly allowance: on the agreement, open **Vouchers > Give this month's allowance**. Running it twice is safe.

## Accountant: money and statements

- Agreement > **Prepaid money > Record money:**
  - money received from the company;
  - money refunded to it;
  - corrections;
  - releasing unused prepaid value to income, only if the agreement allows it.
- Agreement > **Statements > Make a statement** for a period. This drafts every use not already on a statement. For prepaid agreements, the amount is taken from the prepaid money first.
  - **Issue** sends the statement. It cannot change after that.
  - **Mark paid** records the payment.
  - **Void** a wrong statement so its uses can go on a new one.
  - **Download CSV** gives the lines.
- **Vouchers > Voucher reports**, for any period:
  - **Gift vouchers:** value owed at the start, then issued, used, given back on refunds, corrected, cancelled, lost and turned into loyalty points, then value owed at the end. It also shows the value owed today and expired value still held.
  - **Discounts** from discount vouchers.
  - **Uses** that needed a decision.
  - **Corporate:** prepaid money held, amounts owed by companies, overdue amounts and uses not yet billed.
  - **By campaign.** On Chain also **by day** and **by branch**.

## Who can do what (defaults)

| | Owner / Admin | Manager | Accountant | Cashier |
| --- | --- | --- | --- | --- |
| See vouchers | Yes | Yes | Yes | No |
| Make campaigns, issue vouchers | Yes | Yes | No | No |
| Cancel, correct balance, decide on flagged uses | Yes | Yes | No | No |
| Export CSV, print | Yes | Yes | Yes | No |
| Take a voucher on the till | Yes | Yes | No | Yes |
| Sell a gift voucher on the till | Yes | Yes | No | Yes |
| Manager override on the till | Yes | Yes | No | No |
| Voucher reports | Yes | Yes | Yes | No |
| Companies, agreements, employees, allowances | Yes | Yes | See only | No |
| Prepaid money and statements | Yes | No | Yes | No |

The owner (and an admin, for roles below admin) can change these defaults in
Cloud at **Staff > Roles & permissions**. Pick a role, tick or untick what it
may do, and press **Save**. Sensitive rights are marked. **Back to starting
permissions** restores the defaults. The Owner role cannot be changed, and
every change is written to the audit log. Staff get the new rights the next
time they sign in on a till.

The accountant can open companies and agreements to check the money rules,
but cannot change them; the buttons they may not use are hidden.
Everyone sees only their own restaurant. Staff limited to one branch see only
that branch.
