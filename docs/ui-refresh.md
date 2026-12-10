# UI refresh (new DineFlow look)

The new design (dark sidebar, gold accent, rounded white cards) came as a React + Tailwind
prototype with demo data only. We keep all DineFlow logic (offline database, sync, tax engine,
payments, kitchen) and change only how the screens look. Done in two stages:

| Stage | App | Screens |
| ----- | --- | ------- |
| UI-1 | POS till (`apps/pos`) | Sign-in, pairing, home shell (sidebar + header), orders, payment, shift, kitchen, till settings |
| UI-2 | Cloud back office (`apps/web`) | Dashboard, menu, orders, stock, reports, setup, tills, tax documents |

Not copied from the prototype: its flat 10% service charge and "VAT 0%" settings (the tax engine
stays the source of truth), the table map and staff management pages (no backend yet, later stage).

## Stage UI-1: POS till

### What changed and why

| File | Change |
| ---- | ------ |
| `apps/pos/src/renderer/styles.css` | Brand colours as Tailwind theme (`bg-ink`, `text-gold`, `bg-canvas`) and shared classes (`df-btn`, `df-card`, `df-input`, `df-dialog`, `df-pill`). Change a colour here and every screen follows. |
| `apps/pos/src/renderer/ui.tsx` (new) | Small shared pieces: `Logo`, `Dialog`, `Notice`, `CenterCard`, `cn`, `useNow`, `initials`. |
| `screens/HomeScreen.tsx` | New shell: sidebar (Orders, Kitchen, Shift, Till settings, sign out) and a header with status pills, **Connect now** and **Back up now**. Printer and backups moved to the **Till settings** page. |
| `screens/StatusBar.tsx` | Status shown as pills (`StatusPills`), reused in the header. |
| `screens/OrderScreen.tsx` | Category column, menu cards, search box, open/paid order strip, new "Current order" panel. Same actions and the same calls to the main process. |
| `screens/KitchenScreen.tsx` | Kitchen board with New / Preparing / Ready columns. |
| `SignInScreen`, `PairingScreen`, `BlockedScreen`, `PayDialog`, `ShiftPanel`, `PrinterSettings`, `MenuBrowser` | Restyled only. |
| `apps/pos/package.json`, `pnpm-lock.yaml` | Adds `lucide-react` (icons, bundled into the app at build time). |
| `apps/pos/test/electron-smoke.mjs` | The old "Back to orders" button is now the **Orders** item in the sidebar. |

No change to `src/main`, `src/preload` or `src/shared`, so the database, sync, tax and printing
behave exactly as before.

### Try it (PowerShell, from the repo folder)

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/ui-1-pos-restyle
pnpm install
pnpm --filter @dineflow/pos typecheck
pnpm --filter @dineflow/pos lint
pnpm --filter @dineflow/pos test
pnpm --filter @dineflow/pos dev
```

Expected result: the till opens with the dark sidebar. Sign in, start a **New takeaway**, add items,
press **Pay**, take cash, then open **Kitchen** and move the ticket through Start, Ready, Served.

Full check (builds the app and drives it end to end):

```powershell
pnpm --filter @dineflow/pos test:smoke
```

### If something goes wrong

- `Cannot find module 'lucide-react'`: run `pnpm install` again from the repo root.
- Borders look black: you have an old `styles.css`; pull the branch again.
- Smoke test stops at "Back to orders": you have the old test file; pull the branch again.

## Stage UI-2: Cloud back office

### What changed and why

| File | Change |
| ---- | ------ |
| `apps/web/src/Styles/_variables.scss` | Same brand colours as the till (`$color-ink`, `$color-gold`) plus radius sizes. `$color-primary` is now the dark ink colour, so every `btn-primary` follows. |
| `apps/web/src/Styles/common.scss` | Rounder cards and buttons, new `btn-success` and `btn-gold`, `badge-warning` and `badge-danger`, design-style tables, and one style for all text boxes and drop-downs. Shared with the public website, so its forms match too. |
| `Components/Portal/Layout/PortalLayout.tsx` + `.scss` (new) | The frame for every signed-in page: dark sidebar (Dashboard, Orders, Menu, Stock, Sales & reports, Tax invoices, Tills, Restaurant setup, Account settings), sign-out button and a top bar with the page name. To add a page to the menu, add one line to `NAV`. |
| `Components/Portal/Routes/AllRoutes.tsx` | Signed-in routes are now children of one route that checks sign-in once and draws `PortalLayout`. Same URLs as before. |
| Portal pages (Menu, Orders, Tax documents, Reports, Stock, Setup, Tills, Settings) | Removed their own `<Header>` (the sidebar replaces it). Nothing else changed. |
| `Components/Portal/Dashboard` | Welcome banner and a tile for each area. The two developer notes ("2-domain architecture", "securely authenticated") were removed; the media manager stays. |
| `Components/Portal/Menu/Menu.scss` | Tables and labels in the new style. |
| `apps/web/package.json`, `pnpm-lock.yaml` | Adds `lucide-react` (icons). |

The shared `Common/Header` component is not deleted: the public website still uses it.

### Try it (PowerShell)

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/ui-2-cloud-restyle
pnpm install
pnpm --filter @dineflow/web typecheck
pnpm --filter @dineflow/web lint
pnpm dev:api
pnpm dev:web
```

Expected result: sign in to the portal and you land on the dashboard with the dark sidebar. Every
sidebar item opens the same page as before, now inside the frame. Lint shows the same 3 old warnings
in `AuthContext.tsx` and no errors.
