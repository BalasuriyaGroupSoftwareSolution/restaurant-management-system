# Stage 4 acceptance tests: POS shell

## What Stage 4 added

`apps/pos`: the Windows POS app (Electron 45, React 19, Vite, Tailwind, Zustand).

- **Pairing**: a manager creates a terminal in the dashboard and gets an 8-character
  code; the till sends it once and receives its device secret. The secret is kept only
  in a file encrypted by Windows DPAPI (Electron `safeStorage`), never in the database and
  never in the screens.
- **Encrypted database**: SQLite with SQLCipher encryption (`better-sqlite3-multiple-ciphers`).
  Its 32-byte key is random and also DPAPI-protected, so a copy of the database (or of the
  whole folder) cannot be opened on another PC or by another Windows user.
  `synchronous=FULL` so a power cut never loses a committed write. Migrations in
  `src/main/db/migrations.ts`.
- **PIN sign-in, offline**: staff and role permissions are downloaded from the new API
  route `GET /terminals/me/staff` (device-authenticated). PINs are checked against the
  bcrypt hashes. 5 wrong tries lock that person for 5 minutes, then 10, 20, up to 1 hour.
  The count survives a restart. Every sign-in, wrong PIN and lock goes to `audit_log`.
- **72-hour rule**: the till checks in every 5 minutes. If it has not reached the cloud for
  72 hours, selling stops until it does.
- **Disabled or lost till**: the moment the cloud refuses its secret, the till deletes the
  secret, signs everyone out and stops selling for good. Its data is kept (unsent orders
  are recovered in Stage 7). Uninstalling also keeps the data.
- **Backups**: every 6 hours and on close, plus **Back up now**. Kept encrypted (same key),
  last 14. **Restore** (managers with settings permission only) first takes a safety copy,
  then restores, and the till may not sell until it has checked in with the cloud again.
- **Electron security**: context isolation, sandbox, no Node.js in the screens, strict CSP,
  navigation and new windows blocked, every browser permission refused, IPC accepts calls
  only from the POS window and checks every argument, Electron fuses switch off
  run-as-node, `--inspect` and `NODE_OPTIONS`, asar integrity on.
- **Installer**: `pnpm --filter @dineflow/pos dist:win` builds `release/DineFlow POS Setup <version>.exe`
  (NSIS). Signing needs a code-signing certificate: set `CSC_LINK` and `CSC_KEY_PASSWORD`
  first. Without one, Windows SmartScreen warns "unknown publisher".

Selling itself (orders) comes in Stage 6; this stage shows "Ready to sell" or why selling is paused.

## A. Automated tests

```powershell
pnpm install
pnpm --filter @dineflow/pos test          # 20 unit tests, Node
pnpm --filter @dineflow/pos test:smoke    # starts the real app against a fake cloud
```

| # | Test | Passes when |
| --- | --- | --- |
| A1 | Earlier stages | `node scripts/verify-stage1.mjs` ALL PASSED; API e2e pass (now also checks `/terminals/me/staff`) |
| A2 | Electron security checklist | `security.spec.ts`: 9 checks pass (one per checklist line) |
| A3 | Encrypted database | `database.spec.ts`: file has no plain text, wrong key refused, plain SQLite cannot open it |
| A4 | Copied database unreadable elsewhere | `database.spec.ts`: key file protected on PC A cannot be unlocked on PC B |
| A5 | Pairing | wrong code refused, `http://` refused (except localhost), right code pairs once |
| A6 | PIN and lockout | right PIN signs in with the role's permissions; 5 wrong tries lock, also after restart; second lock is longer |
| A7 | 72-hour rule | sells at 71 h offline, stops at 73 h, sells again after a check-in |
| A8 | Disabled till | after the cloud refuses it: no secret, no session, cannot sell, still blocked after restart, data kept |
| A9 | Restore re-syncs first | restore brings old data back, blocks selling until a successful check-in, then the cloud's current staff replace it |
| A10 | Real app smoke test | `test:smoke` prints PASS for every line (no Node.js in the page, CSP blocks injected scripts, navigation blocked, pairing, PIN, backup) |
| A11 | CI | `build-and-test`, `api-e2e` and `pos-windows` are green |

## B. Manual tests (on real Windows PCs)

| # | Test | How | Passes when |
| --- | --- | --- | --- |
| B1 | Installer on Windows 10 | Run `DineFlow POS Setup 0.1.0.exe` on a Windows 10 PC | Installs for all users, desktop shortcut works, app opens on the pairing screen |
| B2 | Installer on Windows 11 | Same on Windows 11 | Same |
| B3 | Pair with the real cloud | Dashboard: create terminal T1, get code. Till: enter the API address and the code | Sign-in screen lists the branch's staff |
| B4 | Survives restart | Sign in, close the app, reboot the PC, open it | Still paired; staff still listed; sign in works with the network cable out |
| B5 | Copied database | Copy `%APPDATA%\DineFlow POS\` to another PC (or another Windows user) and start the app there | App refuses to start ("cannot start") or shows pairing; the data cannot be opened with DB Browser for SQLite |
| B6 | Disabled till | In the dashboard press **Disable** on T1, then on the till press **Connect now** | "This till has been disabled" within seconds; cannot sell after restart |
| B7 | Restore | Sign in as a manager, **Back up now**, then **Restore** it with the cable out | "Selling is paused" (restore); plug the cable in, **Connect now**, then "Ready to sell" |
| B8 | Uninstall keeps data | Uninstall, reinstall | Still paired, data still there |

## C. Results

| Developer | Date | A1 | A2-A9 | A10 | A11 | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | | | | |
