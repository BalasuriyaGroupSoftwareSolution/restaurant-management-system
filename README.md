# DineFlow

Restaurant management SaaS by Balasuriya Group Software Solutions: a cloud dashboard
and API, plus an offline-capable Windows POS.

## Repository layout

```
apps/
  api/            NestJS API (PostgreSQL, Redis, S3 storage)       -> @dineflow/api
  web/            Cloud dashboard and website (React + Vite)       -> @dineflow/web
  pos/            Windows POS (Electron + React)                   -> added in Stage 3
packages/
  shared-types/   Types and constants shared by all apps           -> @dineflow/shared-types
  validation/     Shared validation rules                          -> added in Stage 2
```

The workspace is managed with **pnpm** workspaces and **Turborepo**.

## First-time setup (Windows, PowerShell)

```powershell
corepack enable
corepack prepare pnpm@12.26.0 --activate
pnpm install
pnpm build
pnpm test
```

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs the API and the web app together |
| `pnpm dev:api` | Runs only the API (starts Docker services) |
| `pnpm dev:web` | Runs only the web app |
| `pnpm build` | Builds every package in dependency order |
| `pnpm test` | Runs all unit tests |
| `pnpm lint` / `pnpm typecheck` | Static checks |
| `pnpm --filter @dineflow/api add <pkg>` | Adds a dependency to one app |

See `apps/api/README.md` and `apps/web/README.md` for app-specific details.
