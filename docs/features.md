# DineFlow features and plans

Every module, which plan includes it, and whether it is ready.

## How to read this list

- Each module has a **feature key** (never renamed). Plans include keys; restaurants can also get keys as **add-ons** (request, trial, grant).
- **S** = Starter, **P** = Professional (code BUSINESS), **E** = Enterprise (code CHAIN). ✓ = included; **Add-on** = can be added; — = not offered.
- Plan mapping comes from the migrations AddModuleCatalogue and AddFeatureEntitlements; Balasuriya Group can change it in **Platform > Plans** and **Modules**.
- Status: **Ready** = built and covered by automated tests; **Needs account** = built but needs an outside account or key; **Not built**.

| Plan | Shown as | Limits | Summary |
| --- | --- | --- | --- |
| STARTER | Starter | 1 branch, 2 tills | Orders, kitchen screen, receipts; stock, recipes, cash drawer; customers, loyalty points, promotions |
| BUSINESS | Professional | Up to 3 branches, 10 tills | Everything in Starter; tables, reservations, waiter app; gift and discount vouchers, loyalty tiers; suppliers, food cost, advanced reports |
| CHAIN | Enterprise | No branch or till limit | Everything in Professional; corporate and bulk vouchers, advanced loyalty; regions, stock transfers, attendance, rosters; priority support |

Prices are set in LKR in Platform > Plans (placeholders until Balasuriya Group sets the real prices).

## Feature matrix

### Core

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| pos.core | Point of sale | Orders, payments, receipts, shifts | ✓ | ✓ | ✓ | Ready |
| pos.offline | Offline selling | Sell with no internet; sync later | ✓ | ✓ | ✓ | Ready |
| menu.basic | Menu | Categories, products, modifiers, prices per branch | ✓ | ✓ | ✓ | Ready |
| reports.basic | Sales reports | Daily sales, payments, products, shifts | ✓ | ✓ | ✓ | Ready |
| tax.documents | Tax invoices | VAT and commercial invoices, credit notes, Sri Lanka format (not IRD-approved) | ✓ | ✓ | ✓ | Ready (tax adviser review pending) |
| tax.ramis | RAMIS integration | Send tax documents to IRD RAMIS | Add-on | Add-on | Add-on | Not built: waits for IRD API |

### Kitchen

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| kds.basic | Kitchen screen | Tickets on a till in kitchen mode | ✓ | ✓ | ✓ | Ready |
| kds.multi_device | Kitchen display on many screens | Stations and screens for all tills; hub and cloud relay | Add-on | ✓ | ✓ | Ready |
| kds.analytics | Kitchen timing reports | Preparation times, late orders, station load | Add-on | Add-on | ✓ | Ready |

### Stock and purchasing

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| inventory.basic | Stock | Items, counts, receiving, low-stock alerts | ✓ | ✓ | ✓ | Ready |
| inventory.advanced | Advanced stock | Transfers, batches, expiry, valuation | Add-on | Add-on | ✓ | Ready |
| recipes.basic | Recipes | Stock taken out as dishes sell | ✓ | ✓ | ✓ | Ready |
| recipes.costing | Food cost | Dish cost, margin, food-cost % | Add-on | ✓ | ✓ | Ready |
| purchasing.basic | Suppliers and purchasing | Suppliers, purchase orders, goods received, balances | Add-on | ✓ | ✓ | Ready |
| waste.analytics | Waste reports | Where food is wasted and what it costs | Add-on | Add-on | Add-on | Ready |

### Customers and marketing

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| crm.basic | Customers | List, profiles, visit history, dashboard | ✓ | ✓ | ✓ | Ready |
| crm.advanced | Customer groups and export | Groups, suggestions, export | Add-on | ✓ | ✓ | Ready |
| promotions.basic | Promotions | Discounts, happy hours, combos, coupons | ✓ | ✓ | ✓ | Ready |
| promotions.personalised | Personal offers | Offers for customer groups, suggestions | Add-on | ✓ | ✓ | Ready |
| loyalty.basic | Loyalty points | Earn and use points | ✓ | ✓ | ✓ | Ready |
| loyalty.tiers | Loyalty tiers | Tiers with their own earn rates | Add-on | ✓ | ✓ | Ready |
| loyalty.advanced_rewards | Advanced loyalty | Bonus rules, rewards catalogue | Add-on | Add-on | ✓ | Ready |
| loyalty.voucher_conversion | Voucher balance to points | Gift voucher balance into points | Add-on | Add-on | ✓ | Ready |
| marketing.basic | Marketing campaigns | Email campaigns with consent, scheduled, birthday, win-back | Add-on | Add-on | Add-on | Ready (needs SMTP) |
| marketing.sms | SMS messages | Campaigns and reminders by SMS | Add-on | Add-on | Add-on | Not built: needs SMS account |
| marketing.whatsapp | WhatsApp messages | Campaigns and receipts on WhatsApp | Add-on | Add-on | Add-on | Not built: needs WhatsApp account |
| feedback.basic | Feedback and reviews | Guests rate their visit from a receipt QR | Add-on | Add-on | Add-on | Ready |

### Vouchers

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| voucher.basic | Vouchers | Single vouchers, redeem by QR or code, basic report | Add-on | ✓ | ✓ | Ready |
| voucher.discount | Discount vouchers | %, fixed, free item, buy X get Y | Add-on | ✓ | ✓ | Ready |
| voucher.gift_card | Gift vouchers | Stored value, partial use, history | Add-on | ✓ | ✓ | Ready |
| voucher.export | Voucher export and printing | CSV and QR print sheets | Add-on | ✓ | ✓ | Ready |
| voucher.bulk_generation | Bulk voucher generation | Thousands of unique codes per campaign | Add-on | Add-on | ✓ | Ready |
| voucher.corporate | Corporate vouchers | Accounts, agreements, settlements | Add-on | Add-on | ✓ | Ready |
| voucher.employee_allocation | Employee meal benefits | Employee lists, allowances, allocations | Add-on | Add-on | ✓ | Ready |
| voucher.advanced_analytics | Voucher analytics | Campaign, branch and type reports | Add-on | Add-on | ✓ | Ready |
| voucher.multi_branch | Multi-branch voucher campaigns | Campaigns for chosen branches | Add-on | Add-on | ✓ | Ready |

### Service

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| tables.basic | Tables | Floor plan, status, moving an order to another table | Add-on | ✓ | ✓ | Ready |
| reservations.basic | Reservations | Bookings, waiting list, public booking page | Add-on | ✓ | ✓ | Ready |
| waiter.basic | Waiter app | Orders at the table on a phone | Add-on | ✓ | ✓ | Ready |
| kiosk.basic | Self-service kiosk | Customers order on a kiosk | Add-on | Add-on | Add-on | Ready (card payment not built) |
| online_ordering.basic | Online ordering | Own online store, pickup and delivery | Add-on | Add-on | Add-on | Ready (card payment not built) |
| delivery.basic | Delivery management | Zones, fees, drivers, status | Add-on | Add-on | Add-on | Ready |

### Money and people

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| cash.basic | Cash drawer | Float, cash in/out, counted cash | ✓ | ✓ | ✓ | Ready |
| finance.advanced | Petty cash and profit | Petty cash, bank reconciliation, profit and loss | Add-on | Add-on | ✓ | Ready |
| hr.basic | Staff | Staff, roles, PINs | ✓ | ✓ | ✓ | Ready |
| hr.attendance | Attendance | Clock in/out, hours worked | Add-on | Add-on | ✓ | Ready |
| hr.rostering | Rosters | Weekly rosters, leave, overtime | Add-on | Add-on | ✓ | Ready |
| accounting.integration | Accounting integration | Daily journal export with own account codes | Add-on | Add-on | Add-on | Partial: CSV export ready; direct Xero/QuickBooks not built |

### Business

| Key | Module | What it does | S | P | E | Status |
| --- | --- | --- | --- | --- | --- | --- |
| multi_branch.basic | Multi-branch | Many branches, prices per branch, group reports | — | ✓ | ✓ | Ready |
| multi_branch.regions | Regions | Branches grouped into regions | Add-on | Add-on | ✓ | Ready |
| analytics.advanced | Advanced reports | Compare periods and branches, product mix | Add-on | ✓ | ✓ | Ready |
| analytics.forecasting | Forecasting | Expected sales and stock needs | Add-on | Add-on | ✓ | Ready |
| menu_engineering.basic | Menu engineering | Which dishes earn and sell most | Add-on | Add-on | Add-on | Ready |
| audit.advanced | Advanced access and audit | Approvals, alerts, device history | Add-on | Add-on | ✓ | Ready |
| franchise.basic | Franchise management | Franchisees, royalties, central menus | Add-on | Add-on | Add-on | Ready |
| meal_plans.basic | Meal subscriptions | Prepaid meal plans, renewals | Add-on | Add-on | Add-on | Ready |
| catering.basic | Catering | Quotes, events, packages, costing | Add-on | Add-on | Add-on | Ready |
| ai_assistant.basic | AI business assistant | Ask DineFlow, read-only, answered by Claude | Add-on | Add-on | Add-on | Needs account (ANTHROPIC_API_KEY) |
| market_insights.basic | Market insights | Area prices the owner records | — | — | — | Built; not in any plan yet |

Total: 59 feature keys.

## Built in for every restaurant (not sold separately)

- Multi-tenant security, role permissions and audit log; restaurant and branch switcher.
- Till on a Windows PC, in a tablet's browser, or as an Android app: pairing, PIN sign-in, offline selling, receipts, manager approvals.
- Split a bill by item, join two bills, several payments on one bill.
- Customer display: a second monitor, a second tablet, or a phone.
- Service charge per branch (0% until the owner sets it), sold out button, waiter orders sent to the kitchen by themselves (off until a manager turns it on).
- Billing page, Modules & Add-ons page, dashboard, public front page.

## Balasuriya Group platform features

- Restaurants, plans, modules, add-on requests, platform admins, subscriptions, reminders and suspension. Payments are recorded by hand, or collected by PayHere once the merchant account is set up.
- Nightly backups with download and on-demand run; POS releases with staged rollout.
