# Stage 12 acceptance tests: release (production safety, server image, Windows installer)

## What Stage 12 added

How to publish DineFlow is in [`docs/release.md`](../release.md).

- **Production safety check** (`apps/api/src/config/production-check.ts`): with `NODE_ENV=production` the API
  refuses to start, listing every problem, when a JWT or SHA secret is missing, shorter than 32 characters,
  a development or example value, or the same as another; the database password is empty or a default;
  `SEED_DB=true`; `RAMIS_ADAPTER=fake`; `ALLOWED_ORIGINS` is missing, a wildcard or not https; `API_URL` is
  not https. It checks before start-up and again after `.env` is read, before migrations run.
- **Server image** (`apps/api/Dockerfile`, `.dockerignore`): the API with only its production
  dependencies, running as a normal user, with a health check on `GET /health`. Migrations run on start.
  `apps/api/example.prod.env` lists every setting (a template, no real values). CI builds the image.
- **Windows POS installer** (`apps/pos/electron-builder.yml`): `DineFlow-POS-Setup-<version>.exe`, x64,
  for all users, with a (placeholder) DineFlow icon, Start menu and desktop shortcuts. Uninstalling keeps
  the till's data. Signed when a certificate is given.
- **GitHub Actions "Release POS installer"** (`.github/workflows/release-pos.yml`): on Windows, runs the
  POS tests and the smoke test, builds the installer and its SHA-256, attaches them to the run; a
  `pos-vX.Y.Z` tag also makes a draft GitHub release (the tag must match the POS version).
- **Dashboard: Tills page** (`/tills`, link "Tills" on the dashboard): add a till to a branch and show its one-time
  pairing code with the cloud address to type on the till; pair a replaced PC again; disable a till or report it lost.

The installer itself is built on Windows (GitHub's Windows runner or a developer's PC): the NSIS step does
not run on Linux. The packed app (`win-unpacked`) was checked on Linux: it holds the Windows SQLite driver
outside the archive.

## A. Automated tests

```powershell
pnpm test; pnpm typecheck; pnpm lint
node scripts/verify-stage1.mjs --skip-build
$env:E2E_DATABASE = "true"; pnpm --filter @dineflow/api test:e2e
pnpm --filter @dineflow/pos test:smoke
docker build -f apps/api/Dockerfile -t dineflow-api .
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | verify-stage1 ALL PASSED; all earlier unit, e2e, POS and smoke tests pass |
| A2 | Production check | `production-check.spec.ts`: a complete setup passes; missing, short, development and repeated secrets, default database password, `fake` RAMIS, plain-HTTP and wildcard addresses are each refused with a reason |
| A3 | Server image | `docker build` succeeds (also the CI job `api-image`) |
| A4 | Installer on GitHub | Actions > Release POS installer > Run workflow: green; the artifact has the `.exe` and `.sha256` |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Unsafe settings refused | `docker run --rm -e NODE_ENV=production -e DB_PASSWORD=postgres dineflow-api` | It stops at once and lists the problems (secrets not set, default password, no ALLOWED_ORIGINS) |
| B2 | Server starts | Run the image with a filled-in copy of `example.prod.env` against a test database | Log says the migrations ran and "Application started"; `GET /health` answers |
| B3 | Install | On a clean Windows 10/11 PC (or VM) run the installer from A4 as administrator | Installs to Program Files; DineFlow POS in the Start menu and on the desktop with the DineFlow icon; the app opens |
| B4 | Pair and sell | Dashboard, **Tills**: Add till (name, code T1); type the cloud address and the code shown on the till; sign in, sell and pay cash | Receipt prints; the order is in the dashboard |
| B5 | Update keeps data | Raise the version, build again, install over it | Same pairing, open orders and history are still there |
| B6 | Uninstall keeps data | Uninstall, reinstall | The till's data and pairing are still there |
| B7 | Checksum | `Get-FileHash .\DineFlow-POS-Setup-0.1.0.exe -Algorithm SHA256` | Equals the `.sha256` file |
| B8 | Publish | Follow `docs/release.md` steps 1 and 2 | PR merged with CI green; draft release made from the tag |

## C. Results

| Developer | Date | A1-A4 | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | |

All of A and B, and every earlier stage, must pass before a real restaurant uses DineFlow. The tax
adviser's review (Stage 10, B8) must also be done.
