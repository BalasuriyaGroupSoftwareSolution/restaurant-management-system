# Seed Module

The Seed module initializes the DineFlow database with structured, default starter data. It ensures that essential users (Admin and Regular test user) are correctly populated for local development and staging environments.

---

## 1. Overview

Seeding drops the existing database schema and re-creates it by running every migration, then adds the starter data. It can be invoked via:
1. **Docker Development Container**: Executing `docker compose exec dineflow-api-dev pnpm run seed` against a running dev container.
2. **Environment Variable (`SEED_DB=true`)**: Setting `SEED_DB=true` in development/staging deployments. On application boot, the API executes the seeder and immediately exits cleanly with code `0`.
3. **Standalone Script**: Running `node dist/seed/main.js` with optional command-line arguments.

---

## 2. Seeded Data

The initial seed creates 2 active users:

| User | Email | Password | Role / Details |
| :--- | :--- | :--- | :--- |
| **Admin User** | `dineflow.admin@balasuriya-software.com` (or `--adminEmail`) | `admin@Template.123` (or `--adminPassword`) | First: `Admin`, Last: `User`, Status: `Active`, Provider: `local` |
| **Regular User** | `dineflow.user@balasuriya-software.com` | `user@Template.123` | First: `John`, Last: `Doe`, Status: `Active`, Provider: `local` |

*Note: All email addresses strictly use the domain `@balasuriya-software.com`.*

---

## 3. Seed Options

Available CLI flags:

| Argument | Default | Description |
| :--- | :--- | :--- |
| `--adminEmail` | `dineflow.admin@balasuriya-software.com` | Explicit email for the default admin user. |
| `--adminPassword` | `admin@Template.123` | Explicit password for the default admin user. |
| `--userCount` | `2` | Number of sample users to generate. |
| `--includeSampleUsers`| `false` | Whether to seed additional sample test records. |
| `--environment` | `'dev'` | Target environment (`dev` or `staging`). |

---

## 4. Usage Commands

```bash
# Local development inside Docker container
docker compose exec dineflow-api-dev pnpm run seed

# With custom parameters
docker compose exec dineflow-api-dev pnpm run seed -- --adminEmail custom.admin@balasuriya-software.com --environment dev

# Standalone execution
node dist/seed/main.js
```

