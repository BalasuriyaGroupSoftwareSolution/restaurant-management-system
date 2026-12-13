# Publishing DineFlow (Stage 12)

How to take the code from the developers' PCs to GitHub, build the Windows POS installer, and put
DineFlow Cloud on a server. Do the steps in order. Nothing here is automatic: a person runs each one.

> **Before any real restaurant uses it:** all stage acceptance tests (A and B) pass, the tax adviser has
> reviewed the printed tax invoice, credit note and CSV (Stage 10, B8), and VAT tax invoices for customers
> stay off until then. RAMIS is a **stub**: IRD has not published the Web API specification, so tax
> documents are filed manually (CSV or e-Service). DineFlow is not approved by IRD; do not say it is.

## 1. Put the code on GitHub

Every stage is one commit, and each stage branch starts from the one before, so the last branch
(`feat/s12-release`) holds all of them.

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch feat/s12-release
git log --oneline -14            # Stage 12 down to Stage 1
git push -u origin feat/s12-release
```

Then on GitHub open a pull request from `feat/s12-release` into `main`. Wait for **CI** to pass
(build and tests, API end-to-end tests, Windows POS smoke test, API image), have another developer
review it, and merge it. You may also push the stage branches (`feat/s2-...` to `feat/s11-...`) if you
want to review the stages one at a time; they are already inside `feat/s12-release`.

| If you see | Do this |
| --- | --- |
| `rejected ... fetch first` | `git fetch origin`, then `git rebase origin/main` only if `main` gained commits; ask before rebasing shared branches |
| `Permission denied` / 403 | Sign in to GitHub in Git Credential Manager with an account that can write to the repository |
| CI red | Open the failing job, fix it on the branch, push again. Never skip or delete a test to make it green |

## 2. Build the Windows POS installer

**On GitHub (recommended):** Actions > **Release POS installer** > Run workflow (branch `main`).
It runs the POS tests and the smoke test on Windows, then builds `DineFlow-POS-Setup-<version>.exe`
and its `.sha256`. Download them from the run's **Artifacts**.

For a release, set the version in `apps/pos/package.json` (for example `0.1.0`), merge it, then:

```powershell
git switch main; git pull
git tag pos-v0.1.0
git push origin pos-v0.1.0
```

The workflow then also makes a **draft** GitHub release with the installer, `.sha256`, `.blockmap` and `latest.yml`. Check it, press Publish, then copy the `.exe` download URL and SHA-512 printed by the workflow into **Platform > POS updates** in DineFlow Cloud. Publish it to 10% of tills first, then 50% and 100%. Paired tills download and verify it in the background and install it by themselves when they are free (no open order, unused for 15 minutes, shift closed or 2-5 am). See [pos-auto-update.md](pos-auto-update.md).
The tag must equal `pos-v` + the version, or the workflow stops.

**On a developer's PC (Windows):**

```powershell
pnpm install
pnpm --filter @dineflow/pos dist:win
# -> apps\pos\release\DineFlow-POS-Setup-0.1.0.exe
```

**Code signing:** without a certificate the installer is unsigned and Windows SmartScreen shows
"Windows protected your PC" (More info > Run anyway). For customers, buy a code-signing certificate for
Balasuriya Group Software Solutions, then add the repository secrets `WIN_CSC_LINK` (the .pfx as base64)
and `WIN_CSC_KEY_PASSWORD` (Settings > Secrets and variables > Actions). On a PC set `CSC_LINK` and
`CSC_KEY_PASSWORD` before `dist:win`. Never commit the certificate.

**Installing on a till:** sign in to Windows as the user that will run the POS and run the installer. It
installs for that Windows user (no administrator needed, so later updates are silent) and opens by itself.
Pair it with the code from the dashboard, sign in with a PIN. Uninstalling keeps the till's data (orders not
yet sent are never deleted). After the first install, tills update themselves from **Platform > POS updates**
(see [pos-auto-update.md](pos-auto-update.md)); the data and pairing stay.

## 3. Put DineFlow Cloud (API) on a server

The API runs as one Docker image, built from the repository root:

```powershell
docker build -f apps/api/Dockerfile -t dineflow-api .
```

It needs PostgreSQL 17, Redis, S3-compatible storage and an SMTP account. Copy
`apps/api/example.prod.env` into the server's secret store and fill in every value. Then:

```powershell
docker run -d --name dineflow-api --restart unless-stopped -p 3000:3000 --env-file prod.env dineflow-api
```

- Database migrations run by themselves when the API starts (one server at a time, with a lock).
- **Automated backups:** in production (`BACKUP_ENABLED=true`, `BACKUP_RETENTION_DAYS=30`), the API
  automatically runs a daily backup at **01:00 Sri Lanka time** (`database-backup-job`). It dumps
  PostgreSQL with `pg_dump` (gzipped + SHA-256) and archives all tax documents, invoice requests and
  RAMIS records into S3-compatible storage (`backups/db/` and `backups/documents/`), prunes archives
  older than `BACKUP_RETENTION_DAYS`, and emails SUPER admins if a scheduled run fails. Open
  **Platform > Backups** to view history, download an archive, or run a backup on demand.
- The API **refuses to start** in production if a secret is missing, short or a development value, the
  database password is a default, an address is not https, or `RAMIS_ADAPTER=fake`. It lists every problem.
- Put it behind HTTPS (Nginx, a load balancer or Cloudflare) and set `TRUST_PROXY`. Tills only connect over https.
- `GET /health` answers 200 when the database, Redis and storage are up (Docker's health check uses it).

## 4. Put the dashboard (web) on a server

```powershell
$env:VITE_BACKEND_API_URL = "https://api.your-domain"
$env:VITE_PORTAL_URL = "https://app.your-domain"
$env:VITE_WEBSITE_URL = "https://your-domain"
pnpm --filter @dineflow/web build      # -> apps\web\dist
```

Serve `apps/web/dist` from any static host over HTTPS, sending unknown paths to `index.html`.
Add the dashboard's address to the API's `ALLOWED_ORIGINS`.

## 5. After going live

- Check `GET /health`, **Platform > Backups**, and the dashboard's **Tax invoices** page every day:
  confirm the nightly backup succeeded, check documents waiting for manual filing, and check blocked
  invoice requests (the legal limit to issue is 28 days).
- Test a restore from **Platform > Backups** into a staging PostgreSQL database every month (`gunzip -c dineflow-db-*.sql.gz | psql "$TEST_DB_URL"`). Tills keep their own encrypted backups (Stage 4).
- Keep IRD's RAMIS page under watch. When IRD publishes the Web API specification and the POS rules
  (section 64B), the RAMIS adapter and the till rules are updated in a new stage, with the tax adviser.
