# Stage 2 acceptance tests: multi-tenant core

Stage 3 does not start until every test below has passed and the results are
recorded at the bottom of this file.

## A. Automated tests (each developer)

```powershell
pnpm install --frozen-lockfile
node scripts/verify-stage1.mjs          # Stage 1 checks must still pass (now about 135 tests)
```

Then the end-to-end tests against a real, throw-away PostgreSQL. Start one in Docker
(port 5543, so it does not clash with the dev database):

```powershell
docker run -d --name dineflow-e2e-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=dineflow_e2e -p 5543:5432 postgres:17
$env:E2E_DATABASE="true"; $env:DB_HOST="localhost"; $env:DB_PORT="5543"
$env:DB_USERNAME="postgres"; $env:DB_PASSWORD="postgres"; $env:DB_NAME="dineflow_e2e"
$env:SHA_SECRET="e2e-only-secret"
pnpm --filter @dineflow/api test:e2e
```

The test drops and rebuilds that database, so never point it at a database you need.

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Stage 1 checks | `node scripts/verify-stage1.mjs` prints ALL PASSED |
| A2 | Migrations build an empty database | The e2e run starts from an empty schema and runs `InitialSchema` without errors |
| A3 | Schema matches the code | `pnpm --filter @dineflow/api migration:generate src/database/migrations/Check` (with the same `$env:` values) says "No changes in database schema were found" |
| A4 | Tenant set-up flow | e2e: create tenant (creator becomes OWNER), tax profile, branch, terminal, staff |
| A5 | Sri Lanka TIN rule | e2e: a 5-digit TIN is refused (400); "123 456 789" is stored as 123456789 |
| A6 | Branch invoice series | e2e: a new branch BR03 gets invoice series code BR03; duplicate branch code refused (409) |
| A7 | Terminal pairing | e2e: wrong code refused (401); right code returns a device secret once; the same code cannot be used twice |
| A8 | Device credentials | e2e: `GET /terminals/me` works with the secret and fails (401) with a wrong one |
| A9 | Disable and lost | e2e: a disabled terminal's secret stops working at once; it cannot get a new pairing code; it can then be reported lost |
| A10 | Tenant isolation | e2e: a user of tenant X gets 403 for tenant Y and 404 for tenant Y's branch; tenant Y's lists are empty of X's data |
| A11 | Roles | e2e: a MANAGER cannot create an ADMIN or read tax profiles (403) |
| A12 | PINs | e2e: PIN 1234 refused; 2580 accepted; no PIN hash appears in any response |
| A13 | Permission lists | e2e: defaults are version 0; a change bumps the version; OWNER cannot be changed; unknown permissions refused; a MANAGER cannot change them; other tenants are unaffected |
| A14 | CI | On the Stage 2 PR, both the `build-and-test` and `api-e2e` jobs are green |

## B. Manual tests

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Dev database moved to migrations | In `apps/api`: `docker compose down -v` (deletes the old dev data once), then `pnpm dev:api` | API log shows `ran InitialSchema... migration.` and `/health` is ok |
| B2 | Seed still works | `docker compose exec dineflow-api-dev pnpm run seed`, then log in on the website | Login works |
| B3 | Tenant API by hand | Logged in on the website, call `POST /tenants` (for example with the REST Client in VS Code, sending the session cookies), then `GET /tenants/mine` | The new tenant is listed with role OWNER |

## C. Results

| Developer | Date | A1 | A2-A13 (e2e) | A14 | B1 | B2 | B3 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | |
