# Customers, promotions and loyalty: API reference

Location: `src/customers`, `src/promotions`, `src/loyalty`, `src/audit`, and the till routes in
`src/sync`. The design and the reasons behind it are in
[`docs/customer-intelligence-and-promotions.md`](../../../docs/customer-intelligence-and-promotions.md).

Every back office route needs a signed-in staff member and the restaurant in the tenant header.
The tenant always comes from that context (or from the paired till), never from the request body.
A row of another restaurant answers 404 or an empty list, never its data.

## Permissions

New permissions (added in Stage 2, never renamed):

| Permission | Lets a person | Roles that have it at the start |
| --- | --- | --- |
| `customer.view` | See customers, spend, groups, suggestions, loyalty balances | Owner, Admin, Manager |
| `customer.manage` | Add, edit, deactivate and erase customers | Owner, Admin, Manager |
| `promotion.manage` | Create and edit promotions, groups, coupon codes | Owner, Admin, Manager |
| `promotion.approve` | Switch a promotion on, approve or reject suggestions | Owner, Admin, Manager |
| `loyalty.manage` | Change loyalty settings, add or take away points | Owner, Admin, Manager |

Cashiers can still find and add a customer by phone on the till (that needs only `order.take`).
They do not see spend history. The plan also named `customer.export`; it was not added, because
there is no export yet.

## Customers

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /customers` | customer.view | Search (name, phone, code), filter by status or group, sort, pages |
| `GET /customers/summary` | customer.view | Dashboard figures |
| `GET /customers/lookup?phone=` | customer.view | Find one customer by phone (any way it is written) |
| `GET /customers/:id` | customer.view | Profile with figures (visits, spend, favourites, groups) |
| `GET /customers/:id/orders` | customer.view | Purchase history |
| `GET /customers/:id/history` | customer.view | Audit history of the profile |
| `POST /customers` | customer.manage | Add a customer; gets the next code (C00001...) |
| `PATCH /customers/:id` | customer.manage | Edit, deactivate or reactivate |
| `POST /customers/:id/erase` | customer.manage (owner) | Remove name, phone and other personal data; the sales stay |

## Customer groups (segments)

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /customer-segments` | customer.view | Groups with member counts |
| `GET /customer-segments/:key/members` | customer.view | Members of one group |
| `POST /customer-segments` | promotion.manage | Add a group with a rule |
| `PATCH /customer-segments/:id` | promotion.manage | Change a group's rule or name |
| `DELETE /customer-segments/:id` | promotion.manage | Remove a group you added (starting groups can only be switched off) |
| `POST /customer-segments/refresh` | promotion.manage | Work out every customer's groups now (also runs each night) |

Figures and groups count only PAID orders. They are updated when an order reaches the cloud,
and fully rebuilt each night by the scheduler.

## Promotions

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /promotions` | promotion.manage | List by status |
| `GET /promotions/summary` | promotion.manage | Counts and discount given |
| `GET /promotions/access` | promotion.manage | What the signed-in person may do |
| `POST /promotions/preview` | promotion.manage | Run a draft on a sample order; tax from the tax engine |
| `GET /promotions/:id` | promotion.manage | One promotion with versions and use |
| `POST /promotions` | promotion.manage | Create (draft, version 1) |
| `PUT /promotions/:id` | promotion.manage | Change; makes a new version that needs approval again |
| `POST /promotions/:id/submit` | promotion.manage | Send for approval |
| `POST /promotions/:id/approve` | promotion.approve | Switch on |
| `POST /promotions/:id/reject` | promotion.approve | Send back with a note |
| `POST /promotions/:id/pause` | promotion.manage | Stop sending it to tills |
| `POST /promotions/:id/resume` | promotion.approve | Start again |
| `POST /promotions/:id/end` | promotion.manage | End now |
| `POST /promotions/:id/archive` | promotion.manage | Hide an ended promotion |

## Coupon codes

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /coupons/report` | promotion.manage | One row per promotion with codes: issued, used, discount, flagged |
| `GET /promotions/:id/coupons` | promotion.manage | Codes of a "unique codes" promotion with their state |
| `POST /promotions/:id/coupons` | promotion.manage | Make 1 to 1,000 codes (prefix, uses per code, expiry, or one code for one customer) |
| `POST /coupons/:id/void` | promotion.manage | Cancel a code; tills drop it at their next pull |

## Suggestions (recommendations)

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /customer-recommendations?status=` | customer.view | PENDING (default), APPROVED, REJECTED, EXPIRED or ALL |
| `GET /customer-recommendations/summary` | customer.view | Counts |
| `POST /customer-recommendations/generate` | promotion.manage | Make suggestions now (also runs each night) |
| `POST /customer-recommendations/:id/approve` | promotion.approve | Creates a promotion for that customer only |
| `POST /customer-recommendations/:id/reject` | promotion.approve | Reject with a note |

## Loyalty

| Method and path | Permission | What it does |
| --- | --- | --- |
| `GET /loyalty` | customer.view | Settings and totals (members, points not used yet, last 30 days) |
| `PUT /loyalty` | loyalty.manage | Switch on or off; points per LKR, value of a point, minimum and maximum use, tiers |
| `GET /customers/:id/loyalty` | customer.view | Balance, tier and the last 50 changes |
| `POST /customers/:id/loyalty/adjust` | loyalty.manage | Add or take away points, with a reason (audited) |

Points are earned and used only when a paid order reaches the cloud. Each change has a unique key
(`order:<id>:earn`, `order:<id>:redeem`, ...), so an order sent twice never counts twice.
A refund or void reverses both.

## Till routes (paired till credentials)

| Method and path | What it does |
| --- | --- |
| `GET /sync/customers?since=` | Customers changed since the last pull, with groups, loyalty points and tier |
| `POST /sync/customers` | Save customers added on the till |
| `GET /sync/customers/:id/summary` | Short customer card for the till |
| `GET /sync/promotions` | Approved active promotions, their use, issued coupon codes and loyalty settings |
| `POST /sync/push` | Orders (with `promotions` and `loyalty`) as before; the cloud repeats the promotion check and records redemptions and points |

The cloud never refuses a paid sale because of a promotion. A discount it cannot repeat, a code
used too often, or a limit passed while tills were offline is saved and **flagged** for a manager.
An order whose points discount is more than the points are worth is refused.

## Audit log

Customer edits and erasures, promotion approvals and changes, suggestion decisions, coupon codes
issued or cancelled, loyalty settings and point adjustments are written to `audit_log` with who did
it and when.

## Database

Migrations `1796980000000` to `1797020000000`. The last one only renames indexes and keys so the
entities match the tables; `migration:generate` finds no changes after it.
