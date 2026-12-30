# DineFlow

Restaurant software by Balasuriya Group Software Solutions: a cloud service with a back office and online ordering, and tills that keep selling with no internet.

**Taking over the project?** Start with [docs/handover.md](docs/handover.md). All documents: [docs/README.md](docs/README.md).

```
apps/
  api/            Cloud API (NestJS, PostgreSQL, Redis, S3 storage)
  web/            Back office and public website (React, Vite)
  web/till/       Website till for tablets; runs the code of apps/pos in the browser
  pos/            Windows till (Electron, React, encrypted SQLite)
  till-android/   Android app around the website till: printers, cash drawer, second screen
packages/         Code shared by the cloud and the tills: types, validation,
                  tax (core and Sri Lanka), promotions, loyalty, vouchers
deploy/           Puts everything on one server: setup.ps1, deploy.ps1
docs/             Handover, set-up, operation, user manual, architecture
```

## Quick start (Windows, PowerShell, Docker Desktop running)

```powershell
npm install -g pnpm@12.26.0
pnpm install
copy apps\api\example.dev.env apps\api\.env
copy apps\web\.env.example apps\web\.env
pnpm dev:api      # window 1
pnpm dev:web      # window 2: http://localhost:4000/_Pages/Portal/
```

Demo data, test sign-ins and the other commands: [docs/developer-setup.md](docs/developer-setup.md).
Put it online: [docs/go-live.md](docs/go-live.md).

DineFlow is not IRD-approved software. Tills print receipts; the cloud issues VAT tax invoices, which are filed with IRD by hand.

Proprietary. See [LICENSE](LICENSE).
