# Customers, promotions and loyalty: user guide

For owners, managers and cashiers. The design is in
[`customer-intelligence-and-promotions.md`](customer-intelligence-and-promotions.md); the API is in
[`apps/api/docs/customers-and-promotions.md`](../apps/api/docs/customers-and-promotions.md).

## On the website (back office)

The **Customers** menu has: Customer dashboard, All customers, Customer groups, Loyalty points.
The **Promotions** menu has: All promotions, Offer suggestions, Coupons.
You need the right permission for each page (owners, admins and managers have all of them at the start).

### Customers

- **All customers**: search by name, phone or customer code (C00001). Filter by status or group.
- **Profile**: details, figures (visits, total spend, average order, favourite items, usual time),
  groups, loyalty card, purchase history and the change history.
- **Edit** to change details or marketing consent. **Deactivate** instead of deleting.
- **Erase personal data** (owner only) when a customer asks: name and phone are removed, the sales stay.
- Figures count only **paid** orders. Voided and refunded orders do not count.

### Customer groups

Starting groups: New, Regular, Loyal, VIP, High spending, At risk, Inactive, Discount-oriented.
Groups are worked out from purchases, never set by hand. They update when an order reaches the
cloud and again every night. You can add your own group with a rule (for example "spent LKR 20,000
in 60 days"). Starting groups can be switched off but not removed.

### Promotions

1. **New promotion**: pick a type (discount, buy X get Y, combo, coupon...), what it applies to,
   dates, times, days, branches, and who can get it (everyone, a group, loyalty members, one customer).
2. **Preview** shows it on a sample order, with tax worked out by the tax engine.
3. **Send for approval**. A person with "approve promotions" switches it on.
4. Any later change makes a new version, and the tills stop using it until it is approved again.
5. **Pause**, **Resume**, **End** and **Archive** from the promotion page.

Limits (total uses, per customer, budget) are checked on each till and again in the cloud. When
tills were offline the cloud may find a limit was passed; those orders are **flagged** on the
promotion page. The sale is never cancelled.

### Coupon codes

- One shared code: type it in the promotion form.
- **Unique codes**: tick "Unique codes", approve the promotion, then **Make codes** on its page:
  how many (up to 1,000 at a time), a prefix (for example OPEN), uses per code, expiry, or one code
  for one customer. Codes have no 0, O, 1 or I, so they are easy to read.
- **Cancel** a code you gave by mistake. Tills drop it at their next update.
- **Coupons** page: for each promotion, codes made, used, discount given and flagged uses.

### Offer suggestions

Each night DineFlow suggests personal offers, with the reason in plain words (for example
"Bought Chicken Fried Rice 9 times in 60 days") and the estimated cost. Kinds: favourite item,
welcome back (for customers who stopped coming) and birthday. A customer needs enough purchases
first. **Approve** creates a promotion for that customer only; **Reject** with a note. Nothing is
sent to customers; the offer is used when they next buy.

### Loyalty points

Off until you switch it on (**Loyalty points** page). Settings:

| Setting | Starting value |
| --- | --- |
| Spend for 1 point | LKR 100 |
| Value of 1 point | LKR 1.00 |
| Fewest points that can be used | 100 |
| Most of an order that points can pay | 50% |
| Tiers | none (add, for example, Gold at LKR 20,000 a year earning 1.5x) |

- Points are earned when a **paid** order reaches the cloud, on what was paid.
- A refund or void takes back the points earned and gives back the points used.
- On a customer's profile: balance, tier, history, and **Add or take away points** with a reason
  (recorded with your name).
- The page shows points not used yet and their value: money the restaurant still owes.

## On the till

### Customer on the order

Open **Find customer** on the order, type the phone number or name, and pick the customer or add a
new one (name and phone).
This works offline; a new customer is sent to the cloud later. The card shows their name and
groups; spend history only for staff allowed to see it.

### Automatic promotions

Promotions are applied by themselves as you add items. The **Promotions** panel says what was
applied and why others were not (for example "Needs a customer on the order"). Free items appear as
their own lines. Taking a promotion off needs a manager. Receipts show each promotion.

Type a coupon code in the Promotions panel. A code that is expired, cancelled or already used is
refused with the reason.

### Using points

With a loyalty member on the order, the **Points** panel shows the balance. Type how many points to
use, or tap **Max**. The discount appears as "Points" in the totals and on the receipt, and the
balance left is shown. Tax is worked out after the discount, as with any discount.

### Offline

- Sales, customers, manual discounts, promotions and points keep working offline.
- After **24 hours** without reaching the cloud, automatic promotions and using points pause.
  The till says why. Selling and manual discounts continue. Both start again at the next
  successful update.
- Points used on an offline sale stay taken off the balance on that till until the cloud has the sale.
- If two offline tills use the same single-use code, or spend the same points, both sales stay.
  The cloud flags the second code use, and a balance below zero shows a note on the customer.
