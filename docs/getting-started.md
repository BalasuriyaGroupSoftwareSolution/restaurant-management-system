# Getting started on a developer PC (Windows)

DineFlow has three parts:

| Part                | Who uses it            | Start it with                                   | Address                                |
| ------------------- | ---------------------- | ----------------------------------------------- | -------------------------------------- |
| Cloud API           | everything talks to it | `pnpm dev:api`                                  | `http://localhost:4010`                |
| Dashboard (web)     | owner, manager         | `pnpm dev:web`                                  | `http://localhost:4000/_Pages/Portal/` |
| Till (DineFlow POS) | cashier                | installer, or `pnpm --filter @dineflow/pos dev` | a Windows app                          |

## First time only

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
pnpm install
copy apps\api\example.dev.env apps\api\.env
copy apps\web\.env.example apps\web\.env
```

Start **Docker Desktop** and wait for "Engine running".

## Every day

1. PowerShell window 1: `pnpm dev:api`. Wait for "Application started on port 4010".
   (Docker runs PostgreSQL, Redis and storage; the API itself runs on the PC.)
2. Window 2: `pnpm dev:web`. Open `http://localhost:4000/_Pages/Portal/`.
   That is the back office, where you sign in. `http://localhost:4000` itself is only a
   development page with two buttons: **Back office** and **Public website** (the DineFlow front page).

## A sign-in for testing

New sign-ups need an email confirmation, and development email is not real. Make the test users
instead (this **empties the development database** and creates it again):

```powershell
pnpm --filter @dineflow/api seed
```

Sign in with `dineflow.admin@balasuriya-software.com` / `admin@Template.123`.

## Set up a restaurant and sell

Pick the restaurant and branch once, in the top bar. Every page uses that choice.

1. **Restaurant setup**: create the restaurant, add the tax details, add a branch.
2. **Staff & PINs**: add staff, each with a PIN. Give yourself a PIN too (Change PIN on your row).
3. **Menu**: Categories, then Add item.
4. **Tills**: Add till. The page then shows the cloud address and an 8-character code.
5. Open DineFlow POS. On "Set up this till": cloud address `http://localhost:4010`, and the code.
   (`http://` works only for this PC; a real server needs `https://`.)
6. Choose a staff member, type the PIN, and sell.
7. Back in the back office: **Dashboard**, **Orders**, **Sales reports**, **Stock**, **Tax invoices**.

The till starts each order as a walk-in and remembers the last selected order type (takeaway, dine-in,
or delivery). Customer details are optional: open **Customer / details** and enter a phone number to
find a saved customer. **Register / update customer** shares that contact with the restaurant's other
tills; the till keeps a local copy for offline lookup. Menu products can offer priced choices such as
**Type** (Chicken, Egg, Mix) and **Portion** (Normal, Full).

Balasuriya Group's Platform area (plans, trials, suspending, payments): [`platform-admin.md`](platform-admin.md).

Publishing to GitHub, the installer and a real server: [`release.md`](release.md).
