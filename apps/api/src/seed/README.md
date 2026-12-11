# Seed Module

The Seed module initializes the DineFlow database with structured, default starter data. It ensures that essential users (Admin and Regular test user) are correctly populated for local development and staging environments.

---

## 1. Overview

Seeding is a destructive development/staging operation: it drops the existing database schema, re-creates it by running every migration, then adds environment-specific test data. **Never run the Seed command in production.** Production schema changes are applied separately through the normal migration runner (API startup) or `pnpm --filter @dineflow/api migration:run`; production does not use this module to create or update its schema.

The seed behavior is selected by `--environment`:

- `dev`: creates the development users and DineFlow Demo Cafe, including its menu and sample orders.
- `staging`: creates staging-scoped users and a fixed DineFlow Staging Cafe fixture, including its menu and sample orders. Extra sample users can be enabled explicitly.

1. **Docker Development Container**: Executing `docker compose exec dineflow-api-dev pnpm run seed` against a running dev container.
2. **Environment Variable (`SEED_DB=true`)**: Setting `SEED_DB=true` in development/staging deployments. On application boot, the API executes the destructive seeder and immediately exits cleanly with code `0`. Production startup rejects this setting.
3. **Standalone Script**: Running `node dist/seed/main.js` with optional command-line arguments.

---

## 2. Seeded Data

Each nonproduction seed creates 2 active users and one controlled restaurant owned by the regular user. The restaurant includes a Colombo branch, an unpaired till, menu categories and products, and three sample orders sent to the kitchen. Development uses DineFlow Demo Cafe; staging uses DineFlow Staging Cafe. When `--includeSampleUsers true` is set, it also creates the number of extra sample users specified by `--userCount`.

| User             | Email                                                            | Password                                             | Role / Details                                                             |
| :--------------- | :--------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------- |
| **Admin User**   | `dineflow.admin@gmail.com` (or `--adminEmail`)                   | `admin@Template.123` (or `--adminPassword`)          | First: `Admin`, Last: `User`, Status: `Active`, Provider: `local`          |
| **Regular User** | `dineflow.user@gmail.com`                                        | `user@Template.123`                                  | First: `John`, Last: `Doe`, Status: `Active`, Provider: `local`            |
| **Sample Users** | `dineflow.sample1@gmail.com`, `dineflow.sample2@gmail.com`, etc. | `sample1@Template.123`, `sample2@Template.123`, etc. | Created only when enabled; first: `Sample`, last: `User 1`, `User 2`, etc. |

The development restaurant is **DineFlow Demo Cafe** (`dineflow-demo-cafe`); staging uses **DineFlow Staging Cafe** (`dineflow-staging-cafe`). Both use the same fixed menu of 17 items in 4 categories (Mains, Drinks, Short Eats, Desserts), including Fried Rice and Kottu with types and portions, and three sample dine-in orders for the current business date. 16 items get a sample photo from `menu-images/` (sources and licences in `menu-images/CREDITS.md`), uploaded to file storage; if storage is not reachable the seed carries on without photos.

_Note: Generated email addresses use the domain `@gmail.com`._

---

## 3. Recommended DineFlow Setup

| Data               | Development | Staging           | Production           |
| :----------------- | :---------- | :---------------- | :------------------- |
| Admin user         | Yes         | Yes               | Securely provisioned |
| Regular test user  | Yes         | Yes               | No                   |
| Demo restaurant    | Yes         | Yes               | No                   |
| Sample menu        | Yes         | Yes               | No                   |
| Sample orders      | Yes         | Yes               | No                   |
| Extra sample users | Optional    | Optional          | No                   |
| Real customer data | No          | Prefer anonymized | Yes                  |

Production data should be provisioned through production setup workflows, not the seed command. Seeding is blocked when `NODE_ENV=production`.

## 4. Seed Options

Available CLI flags:

| Argument               | Default                    | Description                                                                                             |
| :--------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------ |
| `--adminEmail`         | `dineflow.admin@gmail.com` | Explicit email for the default admin user.                                                              |
| `--adminPassword`      | `admin@Template.123`       | Explicit password for the default admin user.                                                           |
| `--userCount`          | `2`                        | Number of additional sample users to generate when sample users are enabled.                            |
| `--includeSampleUsers` | `false`                    | Set to `true` to seed additional sample users. The demo restaurant, menu, and orders are always seeded. |
| `--environment`        | `'dev'`                    | Target environment (`dev` or `staging`). Production is rejected.                                        |

---

## 5. Usage Commands

```bash
# Local development inside Docker container
docker compose exec dineflow-api-dev pnpm run seed

# With custom parameters
docker compose exec dineflow-api-dev pnpm run seed -- --adminEmail custom.admin@gmail.com --environment dev

# Add 3 sample users in addition to the admin and regular users
docker compose exec dineflow-api-dev pnpm run seed -- --includeSampleUsers true --userCount 3 --environment dev

# Seed controlled staging test data
docker compose exec dineflow-api-dev pnpm run seed -- --environment staging

# Standalone execution
node dist/seed/main.js
```
