# Set up a developer PC (Windows)

About one hour, once. Everything here is a private test copy; nothing touches the live service.

## 1. Install

1. **Git for Windows** (git-scm.com)
2. **Node.js 22 LTS**, 22.12 or newer (nodejs.org)
3. **pnpm**: `npm install -g pnpm@12.26.0`
4. **Docker Desktop** (docker.com). Open it and wait for "Engine running"
5. **Visual Studio Code**

For the Android app only: Android Studio, or JDK 17 with the Android SDK.

## 2. Get the code

Keep it in `C:\dev`, never in OneDrive: syncing breaks `node_modules`.

```powershell
mkdir C:\dev\BalasuriyaGroup; cd C:\dev\BalasuriyaGroup
git clone https://github.com/BalasuriyaGroupSoftwareSolution/restaurant-management-system.git dineflow
cd dineflow
pnpm install
copy apps\api\example.dev.env apps\api\.env
copy apps\web\.env.example apps\web\.env
```

## 3. Start it

| Window | Command | Then |
| --- | --- | --- |
| 1 | `pnpm dev:api` | Wait for "Application started on port 4010" |
| 2 | `pnpm dev:web` | Back office: http://localhost:4000/_Pages/Portal/ |
| 3, for a Windows till | `pnpm --filter @dineflow/pos dev` | Pair it with `http://localhost:4010` and a code from **Tills** |
| 3, for a tablet till | `pnpm --filter @dineflow/web dev-till` | http://localhost:4000/till/ |

Create the demo restaurant and test users. **This empties the development database first. Never run it on a live server.**

```powershell
pnpm --filter @dineflow/api seed
```

| Sign in as | Email | Password |
| --- | --- | --- |
| Restaurant owner (DineFlow Demo Cafe) | `dineflow.user@gmail.com` | `user@Template.123` |
| Second user | `dineflow.admin@gmail.com` | `admin@Template.123` |

To see the Platform area, make the second user a platform admin:

```powershell
pnpm --filter @dineflow/api platform:admin dineflow.admin@gmail.com SUPER
```

**Make the first sale:** in the back office add staff with a PIN (**Staff & PINs**), then **Tills > Add till**. Type the code on the till, choose the person, type the PIN, open a shift and sell. The order appears in **Orders** within a minute.

## 4. Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm build` | Builds everything in the right order |
| `pnpm test` | All unit tests |
| `pnpm lint`, `pnpm typecheck` | Code checks |
| `$env:E2E_DATABASE="true"; pnpm --filter @dineflow/api test:e2e` | API tests against a throw-away database |
| `pnpm --filter @dineflow/pos test:smoke` | Starts the real Windows till and sells |
| `pnpm --filter @dineflow/web test:till:browser` | Sells on the website till in a real browser (API running, demo data) |
| `pnpm --filter @dineflow/api migration:generate src/database/migrations/<Name>` | Writes a database change; then add it to `migrations/index.ts` |

## 5. How the team works

1. `git switch main; git pull`, then `git switch -c feat/short-name`.
2. Commit, then `git push -u origin feat/short-name`.
3. Open a pull request into `main`. Wait for CI to be green and for another developer's review, then merge.
4. Never skip or delete a test to make CI green. Never commit `.env`, keys or `deploy/prod.env`.

On GitHub, protect `main`: **Settings > Branches**, require a pull request and the CI checks.

## Problems

| You see | Do this |
| --- | --- |
| `ECONNREFUSED ... 5442` | Docker Desktop is not running. Start it and run `pnpm dev:api` again |
| 403 when pushing | Sign in to GitHub again with an account that has Write access |
| GitHub cannot be reached but websites work | `ipconfig /renew` |
| `relation ... does not exist` | `pnpm --filter @dineflow/api migration:run` |
| Strange database errors after pulling | In `apps\api`: `docker compose down -v` (empties the test data), then `pnpm dev:api` and the seed |
