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
A service charge was added later as a setting of each branch, 0% unless the restaurant changes it:
see [service-charge.md](service-charge.md).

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

## Stage UI-3: standard back-office layout (Cloud website)

### What and why

The back office worked, but it did not feel like a normal admin app: every page had its own
restaurant and branch picker, "add" forms were long rows above the tables, dates showed as raw
text and statuses looked different on each page. UI-3 gives every page the same structure, using
the Dec 2026 prototype as the look. **Nothing about the data changed**: same API calls, same routes
(plus one new page), same tax logic, still SCSS (no new styling framework).

### The pieces (use these for any new page)

| File | What it gives you |
| ---- | ----------------- |
| `Components/Portal/Workspace/WorkspaceProvider.tsx`, `workspace-context.ts` (new) | The restaurant and branch chosen **once** in the top bar, remembered on this PC. Read them with `useWorkspace()` (or the old `useTenantBranch()`, which now reads the same thing). |
| `Components/Portal/UI/ui.tsx` + `ui.scss` (new) | `PageHeader` (title, help line, buttons), `Panel` (white box), `Toolbar`, `Tabs`, `Badge`, `StatCard`/`StatGrid`, `EmptyState`, `ErrorBanner`, `Notice`, `RowMenu` (the "···" menu on a row), `Drawer` (side panel for add/edit forms), `Field`/`FieldRow`, `DetailList`, `Bars` (simple bar chart), `ShareBar`. Tables: `<table className="ui-table">`. |
| `Components/Portal/UI/format.ts` (new) | `money`, `day`, `dayTime` (Sri Lanka time), `ago` ("5 min ago"), `clock`. |
| `Components/Portal/Layout/PortalLayout.tsx` + `.scss` | Grouped sidebar (Sell, Menu & stock, Reports & tax, Business; Balasuriya Group folds away), top bar with the switchers, "tills online", date and a user menu (Account settings, Sign out). On a narrow screen the sidebar slides in from a menu button. |
| `Components/Portal/Auth/AuthShell.tsx` (new) | Sign in, sign up and password pages: DineFlow on the left, the form on the right. |

### Pages

| Page | Change |
| ---- | ------ |
| Dashboard | Today's sales, paid and open orders, tills online, sales for the last 7 days, best sellers, latest orders, quick actions. The template's file-upload box is gone from the back office (the public website still has it). |
| Orders | Numbers at the top, tabs (All, Open, Paid, Voided & refunded), search, status badges, times in Sri Lanka time. |
| Menu | Category tabs and search, one table, on/off switch for "selling here", "···" for branch price and archive. Add item and Categories open a side panel (no more `window.prompt`). |
| Sales reports | Quick ranges (Today, Last 7 days, This month, Custom), this branch or all branches, number cards and bar charts. |
| Tills | Status badges, "last seen 5 min ago", Add till in a side panel, actions in "···". |
| Restaurant setup | A "Getting started" checklist, then Restaurant, Tax details and Branches; each "Add" opens a side panel. |
| **Staff & PINs (new page, `/staff`)** | Moved out of Restaurant setup. Add staff and set or change a PIN in a side panel. |
| Billing | Plan, usage and next payment as cards; invoices and payments with badges and proper dates. |
| Restaurants (platform) | Status tabs, search, "···" with Open / Suspend / Reactivate, New restaurant in a side panel. |
| Stock, Tax invoices, other platform pages, Account settings | New page header, top-bar switchers instead of their own pickers, and the same panel and table style (via `Menu/Menu.scss`). Their forms are unchanged. |

### Try it (PowerShell)

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/ui-3-standard-back-office
pnpm install
pnpm --filter @dineflow/web typecheck
pnpm --filter @dineflow/web lint
pnpm dev:api
pnpm dev:web
```

Expected result: lint shows the same 3 old warnings (`AuthContext.tsx`, `SessionManager.tsx`) and no
errors. Sign in: the sign-in page has the dark DineFlow panel on the left. Inside, the restaurant and
branch are in the top bar; change the branch and the Orders, Menu, Tills and Dashboard pages follow.

## Dashboard: standard restaurant dashboard

**What:** the Dashboard (`apps/web/src/Components/Portal/Dashboard/`) is now laid out like a usual
restaurant back-office home page. **Why:** owners asked for the numbers they check every day on one
screen. Every figure comes from API routes that already exist; nothing is estimated in the browser
and no new endpoint was needed.

| Part | Where the numbers come from |
| --- | --- |
| Range tabs: Today, Yesterday, Last 7 days, Last 30 days | Each range is compared with the same number of days just before it (`/reports/sales` called twice). |
| Cards: Sales, Paid orders, Average order (with ▲/▼ % change) | `/reports/sales` for the chosen branch. Cards show whole rupees; Sales reports show exact amounts. |
| Cards: Open orders now, Tills online | `/branches/:id/orders?date=today` and `/terminals` (online = seen in the last 10 minutes). |
| Chart | Sales by hour for one day, sales by day for 7 or 30 days (`byHour`, `byDay`). |
| Needs attention | Tax mismatches (report), late or waiting tax invoice requests, rejected or due tax documents (`/tax-filing/summary`), offline tills, low stock (`/branches/:id/stock`), DineFlow payment overdue or trial ending (`/billing/status`). Each line links to the page that fixes it. If a role cannot read one of these, that line is simply not shown. |
| Best sellers, How customers paid, Order types | `topItems`, `byPayment`, `byChannel` and `kitchen` from the same report. |
| Recent orders, Tills | Today's orders (newest 7) and every till with its status and version. |

The page refreshes itself every minute. Shared pieces added to `UI/ui.tsx`: `StatCard` takes a `delta`,
and `Bars` can print a value over each bar; `percentChange()` is in `UI/format.ts`.

### Try it (PowerShell)

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/seed-demo-data
pnpm --filter @dineflow/web typecheck
pnpm --filter @dineflow/web lint
pnpm dev:api
pnpm dev:web
```

Expected result: sign in and open Dashboard. With the demo data you see today's sales against
yesterday, the hourly chart and the tills. Click "Last 7 days": the chart switches to days and the
cards compare with the 7 days before. Make the browser window about 1024 px wide: the cards wrap to
two rows and nothing scrolls sideways.

## Public website: DineFlow front page

**What:** the second web app (`_Pages/Website`, built with `pnpm build-website`) was still the
template: a "Website Dashboard" with "Welcome, Admin!", an account settings button and a file upload
test box. It is now the public DineFlow front page. **Why:** restaurants only work in the back office
(the Portal app), so a second dashboard and a second sign-in were confusing.

| Before | Now |
| --- | --- |
| `/` sent you to a template dashboard | `/` is the DineFlow front page: features, how it works, **Sign in** and **Start free trial** |
| Website had its own Login, Sign-up, Password pages, Dashboard and Settings | Those addresses forward to the same page in the back office (an email link with `?token=` keeps its token) |
| Signed-in visitors saw "Welcome, Admin!" | They see **Open back office** |
| `Common/Header` and `Common/MediaManager` (only used by that dashboard) | Removed. Account settings stay in the back office user menu. |
| `http://localhost:4000` dev page with two unlabelled OPEN buttons | Says which one is the back office and which is the public website |

Files: `Components/Website/Landing/` (the page), `Components/Website/portal-link.ts` (builds back-office
links), `Components/Website/Routes/WebsiteRoutes.tsx`. The web Playwright tests now expect the
back-office sign-in headings, and `tests/website/landing.spec.ts` checks the front page.

### Try it (PowerShell)

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/seed-demo-data
pnpm dev:api
pnpm dev:web
```

Open `http://localhost:4000/_Pages/Website/`. Expected result: the dark DineFlow front page. Click
**Sign in**: you land on the back office sign-in page. After signing in, open the Website address
again: the button now says **Open back office**. `http://localhost:4000/_Pages/Website/dashboard`
forwards to the back office Dashboard.
