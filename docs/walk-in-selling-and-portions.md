# Walk-in selling, quick entry, types and portions

This change makes the till fit how Sri Lankan restaurants sell: most customers
are walk-ins, sales follow one another without a break, and rice or kottu is
priced by type (Chicken, Egg, Mix) and portion (Normal, Full, 1/2/4 portions).

## 1. Walk-in by default (till)

- There is no "start order" step. Tapping an item, or pressing Enter in the
  quick entry box, starts an order of the chosen type (Takeaway, Dine in or
  Delivery) if none is on screen. The type buttons remember the last choice.
- An order with no customer name and no table shows as **Walk-in**.
- Dine in no longer needs a table (`order-service.ts`, `details()`): many
  places sell dine-in at the counter. Delivery still needs a phone and an
  address, so the details dialog opens first for a delivery order.
- **Details** on the order adds a table, guests, customer name or note later.
- A VAT tax invoice still asks for the buyer at Pay, as before. Receipts and
  invoices are unchanged.

## 2. Continuous selling (till)

- After Pay, **Next order** (focused, so Enter works) clears the screen.
- After **Send to kitchen**, the screen clears too. The order waits in the
  queue strip (Open) until someone taps it to add items or take payment.
- Orders are only created when the first item is added, so the queue never
  fills with empty orders and receipt numbers are not wasted.

## 3. Quick entry box (till)

`apps/pos/src/renderer/quick-entry.ts`

- Type part of a name, an item code (SKU) or a barcode, then press Enter to
  add the best match. The best match has a gold outline.
- Order of matches: exact code or barcode, then names that start with the
  text, then names with a word that starts with it, then names containing it.
- `3*fri`, `3x fri` or `3 x fri` adds 3 (a shortcut for fast cashiers; the
  box's hint only says "Item name or code"). Escape clears the box.
- Typing anywhere on the screen (or a barcode scanner) goes into the box.

## 4. Types and portions (menu)

### How it is stored (one small structural change)

The catalog already had **variants**: sellable versions of a product, each
with its own full price, and per-branch price overrides keyed by variant.
We keep that and add labels so the till can show two rows of buttons:

| Table             | New column    | Example   | Meaning                                  |
| ----------------- | ------------- | --------- | ---------------------------------------- |
| `product`         | `option1Name` | `Type`    | Title of the first button row (or null)  |
| `product`         | `option2Name` | `Portion` | Title of the second button row (or null) |
| `product_variant` | `option1`     | `Chicken` | This variant's value in the first row    |
| `product_variant` | `option2`     | `Full`    | This variant's value in the second row   |

Migration: `apps/api/src/database/migrations/1796890000000-AddMenuOptions.ts`.
It only adds nullable columns, so existing items keep working (null = plain
sizes, exactly as before).

Each **combination** is one variant with its **full** price, for example
`Chicken · Full = 1,450.00`. Prices are not "base + extra", because real menus
do not add up evenly. So nothing about pricing, branch prices, tax or order
lines changes: the till sells a variant, and the variant's price is the line
price that goes into the tax engine.

### Rules (API, `product.service.ts`, `assertOptions`)

- A second row needs a first row.
- When a product has rows, every variant must have a value in each row.
- No two variants may be the same combination (case is ignored).

### What the till receives (`packages/shared-types/src/menu.ts`)

`resolveBranchMenu` adds `options` to each product, for example
`[{ name: 'Type', values: ['Chicken', 'Egg'] }, { name: 'Portion', values: ['Normal', 'Full'] }]`,
listing only values that this branch sells. `findVariant(product, ['Chicken', 'Full'])`
returns the matching variant. If any variant is missing a value, the till falls
back to plain size buttons.

The POS stores menu rows as JSON (`menu_row` table), so **the till's local
SQLite needs no migration**. Rows pulled before this change simply have no
option fields and are read as plain sizes.

### Back office

Menu, row menu, **Types & portions** opens a side panel: name the rows, tap
the choices from the restaurant's **Portions list** (or type another), and
fill the price grid. **Add item** can pick portions straight away, each with
its own price (see `menu-photos-and-smart-till.md`). An empty cell means "not
sold". Saving keeps the existing variant ids (matched by their values), so
branch prices and price history stay. **Price at branch** now lists each
combination for items that have them.

### Till

Tapping an item with rows opens a picker with big buttons, one row per option.
Once the other rows are picked, each button shows the price it would give.
With one row (or plain sizes) and no extras, one tap adds the item. With two
rows, tap one in each row and then **Add**. The quantity can be set in the picker.

## Demo data

The seed adds **Fried Rice** (Chicken, Egg, Mix by Normal, Full) and **Kottu**
(Chicken, Egg, Cheese by 1, 2, 4 portions).

## Tests

- POS: `order-service.spec.ts` (walk-in orders, selling a combination at its
  price), `menu-sync.spec.ts` (option rows, branch prices, old rows),
  `quick-entry.spec.ts`.
- API: `test/catalog.e2e-spec.ts` (create, validate, keep ids), seed spec.
- Smoke: `apps/pos/test/electron-smoke.mjs` sells Kottu Chicken 2 portions and
  uses quick entry at 1024x768. Set `SMOKE_SHOTS=<folder>` to save screenshots.
