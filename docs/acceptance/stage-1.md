# Stage 1 acceptance tests: monorepo and team workflow

Stage 2 does not start until every test below has passed and the results are
recorded at the bottom of this file in the Stage 1 pull request.

## A. Automated checks (each developer, on their own PC)

Run from a fresh clone, in PowerShell, in a folder outside OneDrive (for example `C:\dev`):

```powershell
git clone https://github.com/BalasuriyaGroupSoftwareSolution/restaurant-management-system.git
cd restaurant-management-system
git checkout chore/dineflow-cleanup   # until it is merged; then use main
node scripts/verify-stage1.mjs
```

| # | Test | Pass when |
| --- | --- | --- |
| A1 | Node.js version | 22.12 or newer |
| A2 | pnpm version | exactly the `packageManager` version (12.26.0) |
| A3 | Workspace layout | `apps/api`, `apps/web`, `packages/shared-types` exist; old `api/`, `web/` and per-app lockfiles are gone |
| A4 | Package names | all start with `@dineflow/` |
| A5 | Line endings in Git | no text file stored with CRLF (Windows scripts excepted) |
| A6 | Docker start script | `apps/api/infra/start.sh` is LF on disk |
| A7 | Template names | no "Odysseus" left anywhere |
| A8 | Install | `pnpm install --frozen-lockfile` succeeds without changing the lockfile |
| A9 | Build | `pnpm build` succeeds |
| A10 | Type check | `pnpm typecheck` reports 0 errors |
| A11 | Lint | `pnpm lint` reports 0 errors (warnings allowed) |
| A12 | Unit tests | `pnpm test` passes (114 API tests at the end of Stage 1) |

The script prints PASS or FAIL for each line and ends with `ALL PASSED`.

## B. Manual checks

| # | Test | How | Pass when |
| --- | --- | --- | --- |
| B1 | API starts in Docker | Copy `apps/api/example.dev.env` to `apps/api/.env`, start Docker Desktop, run `pnpm dev:api` | Containers `dineflow-api-dev`, `dineflow-db-dev`, `dineflow-redis-dev` and `dineflow-garage-dev` are running and `http://localhost:3000/health` returns status ok |
| B2 | Web app starts | `pnpm dev:web` | The website opens in the browser with the DineFlow title |
| B3 | Login works end to end | With B1 running, in `apps/api` run `docker compose exec dineflow-api-dev pnpm run seed`, then log in on the website with the seeded admin (see `apps/api/src/seed/README.md`) | Dashboard shows after login; logout works |
| B4 | CI runs on a pull request | Open the Stage 1 PR on GitHub | The `CI` workflow runs and every step is green, including typecheck and lint |
| B5 | Branch protection | GitHub, Settings, Branches, rule for `main` | Requires a PR, 1 approval and a passing `CI` check; direct pushes to `main` are refused |
| B6 | All four developers | Each developer runs section A on their own PC | Four `ALL PASSED` results recorded below |

## C. Results

| Developer | Date | A (script) | B1 | B2 | B3 | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |
| | | | | | | |
| | | | | | | |
| | | | | | | |

B4 and B5 are checked once by the reviewer of the Stage 1 PR.
