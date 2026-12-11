# Menu photos and the photo till screen

Menu items can now have a photo. The back office uploads it, the cloud keeps
it, every till downloads a copy (so photos show offline too), and the till's
menu is a grid of photo tiles with category colours.

![Till at 1024x768 with photo tiles](images/till-photo-tiles-1024.png)

## 1. For restaurant staff

**Add a photo to an item (back office, Menu page)**

1. Click **Add item**. The drawer starts with a photo box: click **Add photo**
   (or drop a file on the box), then fill in the item as usual and **Save item**.
2. For an item that already exists, click its little picture in the list, or
   use the row menu (**⋯**) and choose **Add photo** / **Change photo**.
3. **Replace photo** picks a new one. **Remove photo** takes it off (the till
   then shows a coloured tile with the item's initials).

JPG, PNG and WebP work. The browser shrinks big phone photos before sending
them, so a 10 MB photo uploads as about 100 to 200 KB. Tills show the new
photo within about a minute.

**No photo of your own yet? Use a sample photo**

- Under the photo box, click **No photo? Pick a sample photo** and tap one
  (kottu, fried rice, rice and curry, biryani, tea, coffee, cake and more).
- Or click **Add sample photos** at the top of the Menu page: every item
  without a photo gets the sample that fits its name (Chicken Kottu gets the
  chicken kottu photo, Ceylon Tea the tea photo). Items that already have a
  photo, and items no sample fits, are left alone. The button shows only
  while some item has no photo.

**Portions & types list**

- **Portions list** (top of the Menu page) holds your standard portions
  (Small, Regular, Large, Normal, Full, Half) and types (Chicken, Egg,
  Vegetable, Fish, ...). Add, rename, move up or down, or delete. A new
  restaurant starts with that standard list.
- **Add item** shows the portions as buttons: tap the ones the item comes in
  and enter each one's price. With no portion picked, the item has one price.
- **Types & portions** (row menu) uses the same buttons for both rows. Not on
  the list? Type it in **Other…**. **Edit the list** opens the list.
- Changing the list never changes items already on the menu: they keep the
  names they were saved with.

**On the till**

- Each item is a photo tile with its name on a band in the category colour,
  and the price in the corner (`from …` for items with types or portions).
- Categories are on the left with their colour. **Popular** appears once the
  till has sold something: it lists this till's best sellers (they also get a
  gold star). **All items** shows the whole menu.
- Typing anywhere searches the whole menu (the box says "Item name or code").
  The best match is outlined in gold; Enter adds it.
- In the order, an item's type and portion show as small labels under its
  name (e.g. "Chicken" "Full").
- On a small till (narrower than 1280 px, e.g. 1024x768) the left bar shows
  icons only, so the menu gets three columns of tiles.

## 2. How it works (for developers)

| Part | Where | What it does |
| --- | --- | --- |
| Database | `product.imageKey` (migration `1796960000000-AddProductImage`) | Where the photo is kept in file storage, or null. |
| Upload | `POST /menu/products/:id/image` (field `image`), `DELETE /menu/products/:id/image` | Owners, admins and tenant-wide managers. Max 5 MB. The type is checked from the file's first bytes: JPG, PNG, WebP only (no SVG, no GIF). Each upload gets a new random file name; the old file is deleted. `apps/api/src/catalog/images/` |
| Serving | `GET /menu-images/<tenantId>/<file>` | Public (no login), like a guest-facing menu photo. Cached for a year (`immutable`), because a file's name changes whenever the photo does. |
| Menu feed | `ProductRow.imagePath`, `BranchMenuProduct.imagePath` (`packages/shared-types/src/menu.ts`) | Setting a photo updates the product row, so the normal menu sync sends the new path to every till. |
| Till cache | `apps/pos/src/main/cloud/menu-images.ts` | After each menu pull the main process downloads missing photos to `%APPDATA%\DineFlow POS\menu-images` and deletes ones no item uses. The screens never call the internet. |
| Till display | `dfimg://menu/<file>` (registered in `main.ts`, allowed in the CSP `img-src`) | Serves only files from that folder with a valid photo name. Tiles fall back to a coloured tile and try again while a photo is still downloading. |
| Till screen | `apps/pos/src/renderer/screens/MenuTiles.tsx`, `popularity.ts` | Tiles, category rail, Popular (counts kept on the till, fading by a fifth a day). |
| Back office | `apps/web/src/Components/Portal/Menu/menu-photo.tsx`, `menu-photo-api.ts` | Photo picker, shrinking in the browser, upload and remove. |
| Sample photos | `apps/api/src/catalog/images/sample-photos.ts`; `GET /menu/sample-photos`, `POST /menu/sample-photos/fill`, `POST /menu/products/:id/image/sample`, public `GET /menu-sample-photos/<file>` | The seed's photos (`src/seed/menu-images`, licences in `CREDITS.md`) offered to every restaurant. `bestSampleFor` matches whole words in the item name; the longest match wins. A picked sample is stored as the item's own copy, like an upload. |
| Portions & types list | `menu_option_preset` (migration `1796970000000-AddMenuOptionPresets`), `apps/api/src/catalog/option-presets/`; `GET/POST /menu/option-presets`, `PATCH/DELETE /menu/option-presets/:id` | Per restaurant, kind `TYPE` or `PORTION`, unique name per kind (case-insensitive). The standard list is added the first time a restaurant reads it (so deleting every name brings the standard list back). Only names: items keep their own values. Back office: `menu-presets.tsx`, `menu-presets-api.ts`. |

Tax, prices, receipts and VAT invoices are unchanged.

## 3. Demo menu

The dev and staging seed now creates 17 items in 4 categories (Mains, Drinks,
Short Eats, Desserts), 16 of them with a sample photo. Bottled Water has none
on purpose, to show the coloured tile. The photos are in
`apps/api/src/seed/menu-images/`; **their sources and licences are in
[`CREDITS.md`](../apps/api/src/seed/menu-images/CREDITS.md)** (Unsplash
License, plus two kottu photos under CC BY-SA from Wikimedia Commons). They
are only for demos: a real restaurant should upload photos of its own food.

## 4. Rolling it out

1. **Cloud**: deploy the API. It runs the new migration on start (one nullable
   column, safe for existing data). File storage (S3 / Garage) must be set up,
   as it already is for other uploads.
2. **Back office**: deploy the web app.
3. **Tills**: install the new POS build. Older tills keep working; they just
   ignore photos.
4. To see the demo photos on a dev PC, re-run the seed. Warning: the seed
   wipes the database it points at, so only run it on a dev or test database.

## 5. Tests

- API: `menu-image.service.spec.ts` (file types, replace, remove, other
  restaurants, odd file names) and the seed test (16 photos uploaded).
- POS: `menu-images.spec.ts` (download once, retry, clean up, no path tricks),
  `popularity.spec.ts`, and the till smoke test, which now checks that photos
  download once, show on the tiles, and still show after an offline restart.
