# Getting started on a developer PC (Windows)

DineFlow has three parts:

| Part | Who uses it | Start it with | Address |
| --- | --- | --- | --- |
| Cloud API | everything talks to it | `pnpm dev:api` | `http://localhost:4010` |
| Dashboard (web) | owner, manager | `pnpm dev:web` | `http://localhost:4000/_Pages/Portal/` |
| Till (DineFlow POS) | cashier | installer, or `pnpm --filter @dineflow/pos dev` | a Windows app |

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

## A sign-in for testing

New sign-ups need an email confirmation, and development email is not real. Make the test users
instead (this **empties the development database** and creates it again):

```powershell
pnpm --filter @dineflow/api seed
```

Sign in with `dineflow.admin@balasuriya-software.com` / `admin@Template.123`.

## Set up a restaurant and sell

1. Dashboard, **Restaurant setup**: create the restaurant, save the tax details, add a branch,
   add staff with a PIN (also set your own PIN on the OWNER row).
2. **Manage the menu**: add a category and products.
3. **Tills**: Add till, then keep the page open; it shows the cloud address and an 8-character code.
4. Open DineFlow POS. On "Set up this till": cloud address `http://localhost:4010`, and the code.
   (`http://` works only for this PC; a real server needs `https://`.)
5. Choose a staff member, type the PIN, and sell.
6. Back in the dashboard: **Orders from tills**, **Reports**, **Stock**, **Tax invoices**.

Balasuriya Group's Platform area (plans, trials, suspending, payments): [`platform-admin.md`](platform-admin.md).

Publishing to GitHub, the installer and a real server: [`release.md`](release.md).
