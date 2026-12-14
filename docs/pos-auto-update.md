# POS automatic updates

When Balasuriya Group releases a new DineFlow POS version, every restaurant's till downloads it and
installs it by itself, at a moment when nobody is selling. Nobody at the restaurant has to click
anything. This page explains how it works, what changed, how to test it, and how to release a version.

## 1. How it works

```
Developer            GitHub Actions             DineFlow Cloud                   Till (each restaurant)
---------            --------------             --------------                   ----------------------
bump version  --->   build + sign installer --> Platform > POS updates:          every 5 min check-in:
tag pos-vX.Y.Z       (release-pos.yml)          publish vX.Y.Z to 10% of tills   GET /pos-updates/latest?terminal=<id>
                                                raise to 50%, then 100%          download .exe, check SHA-512 + publisher
                                                                                 wait until the till is free
                                                                                 backup -> silent install -> restart
```

**When does a till install?** Every minute the till asks itself. It installs only when **all** of these are true:

| Rule | Why |
| --- | --- |
| No open order on this till | A restart in the middle of a sale is never acceptable |
| Nobody has touched the keyboard, mouse or screen for 15 minutes | The till is not being used |
| The shift is closed, **or** it is between 2 and 5 am (restaurant time) | Restaurants that leave a shift open overnight still update at night |
| A manager has not postponed it | A manager can delay a normal update a day at a time, for at most 3 days |
| It has not failed 3 times already | A broken installer cannot restart the till again and again |

**What staff see**, like Windows Update: when the update is downloaded, a Windows notification pops up
at the bottom right ("DineFlow POS v0.4.0 is ready"). Clicking it brings the till to the front. The top bar
shows **Update ready**, and a blue banner on every screen says when it will install, with **Install now**
and **Postpone** for managers.

A **required** (mandatory) update cannot be postponed, but still waits for the same safe moment.
A manager can always press **Install now** (still refused while an order is open). A backup of the
till's database is taken before every install. The till's data and pairing are kept.

**Staged rollout.** Each release has a "Send to" share: 0%, 10%, 25%, 50% or 100% of tills. Each till always
lands in the same place in the queue for a release, so going from 10% to 50% only adds tills. Tills outside
the share get the previous version. 0% pauses a release.

**Safety checks before the installer runs:**
1. SHA-512 (and SHA-256 if given) must match what was published in DineFlow Cloud.
2. If the running POS is code-signed, the new installer must be validly signed by the same publisher
   (Windows Authenticode). So even someone who broke into DineFlow Cloud could not push their own program
   to every till. While the POS is still unsigned, this check is skipped (and logged).

## 2. What changed (and why)

| File | Change |
| --- | --- |
| `apps/pos/electron-builder.yml` | **Install type changed from per-machine to per-user (one-click).** A per-machine install lives in Program Files and needs a Windows admin (UAC) prompt for every update, and nobody is at the till at 3 am to click Yes. A per-user install lives under `%LOCALAPPDATA%\Programs\` and can update silently. The till's data was already per-user (`%APPDATA%\DineFlow POS`), so nothing moves. |
| `apps/pos/src/main/cloud/update-policy.ts` (new) | The rules in the table above, as small pure functions |
| `apps/pos/src/main/cloud/installer-signature.ts` (new) | The publisher check (PowerShell `Get-AuthenticodeSignature`) |
| `apps/pos/src/main/cloud/pos-updater.ts` | Sends the till id (for rollout), runs the publisher check, starts the installer with `/S --updated --force-run` so DineFlow POS opens again after the install |
| `apps/pos/src/main/pos/pos-service.ts` | `autoUpdateTick()`, `postponeUpdate()`, install attempts and their result on the next start (audit log: `pos.update_auto_install`, `pos.update_install`, `pos.update_postponed`, `pos.updated`, `pos.update_failed`) |
| `apps/pos/src/main/cloud/update-notifier.ts` (new) | Windows notification once per downloaded version |
| `apps/pos/src/main/main.ts` | Shows the notification (click brings the till to the front); runs the tick every minute (installed app only, never in development); idle time from Electron `powerMonitor` |
| `apps/pos/src/renderer/screens/HomeScreen.tsx` | Banner: what the update is waiting for, **Postpone** and **Install now** for managers |
| `apps/api/.../pos-release.entity.ts`, migration `1797100000000-AddPosReleaseRollout` | New column `rolloutPercent` (existing releases: 100) |
| `apps/api/src/platform/pos-updates.service.ts` | Rollout buckets; tills outside a rollout get the previous release; fleet table shows who is in the rollout |
| `apps/web/.../PlatformUpdatesPage.tsx` | "Send to" on publish, rollout per release, clearer till version column |

The old manager-only **Install & restart** flow is replaced, not added to: managers now see **Install now**
and **Postpone**, and the till does the rest by itself.

## 3. Get the branch and run the tests

The branch is `feat/pos-auto-update`, made from `main` (479ea6d). It does not touch your other
branches or your uncommitted work.

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git fetch .claude-xfer\pos-auto-update.bundle feat/pos-auto-update:feat/pos-auto-update
git log --oneline -2 feat/pos-auto-update
```

Commit your current work first (or `git stash`), then:

```powershell
git switch feat/pos-auto-update
pnpm install
pnpm --filter @dineflow/shared-types build
pnpm --filter @dineflow/pos test          # 96 tests, includes auto-update.spec.ts and update-policy.spec.ts
pnpm --filter @dineflow/api test          # 188 tests
pnpm --filter @dineflow/pos test:smoke    # Electron smoke test at 1024x768
```

Expected: everything passes. For the API end-to-end tests (Docker running), run them as in
`docs/getting-started.md`; `test/platform.e2e-spec.ts` now also checks the rollout.

Apply the database change on your local database:

```powershell
pnpm --filter @dineflow/api migration:run
```

Expected: `Migration AddPosReleaseRollout1797100000000 has been executed successfully.`

## 4. One-time: reinstall tills that have the old per-machine POS

Only PCs where DineFlow POS was installed **before** this change (developer PCs, test tills).

1. Make sure the till has no unsent orders (Settings shows the outbox; it must be 0) and press **Back up now**.
2. Windows Settings > Apps > DineFlow POS > Uninstall. The data in `%APPDATA%\DineFlow POS` is kept.
3. Run the new `DineFlow-POS-Setup-<version>.exe`. No admin prompt appears. It opens by itself.
4. Expected: the till is still paired, staff can sign in, open orders and history are there.

## 5. Test an automatic update end to end (one Windows PC)

1. In `apps/pos/package.json` set `"version": "0.3.0"`, then `pnpm --filter @dineflow/pos dist:win` and
   install `apps\pos\release\DineFlow-POS-Setup-0.3.0.exe`. Pair it with your local API and sign in.
2. Set the version to `0.3.1` and run `dist:win` again. Serve the folder:
   ```powershell
   cd apps\pos\release
   python -m http.server 8099      # or: npx http-server -p 8099
   ```
   Open `latest.yml` in that folder and copy the `sha512:` value.
3. In the web app, sign in as a platform SUPER admin, open **Platform > POS updates**, publish
   version `0.3.1`, URL `http://localhost:8099/DineFlow-POS-Setup-0.3.1.exe`, the SHA-512, Send to **100%**.
4. On the till: Settings > **Check for updates** (or wait up to 5 minutes).
   Expected: a Windows notification "DineFlow POS v0.3.1 is ready" pops up at the bottom right (within a
   minute); clicking it brings the till to the front. The blue banner says v0.3.1 is downloaded and "installs by itself after nobody has used this till for 15 minutes".
5. Open an order with one item, then leave the PC alone for 15+ minutes.
   Expected: nothing happens; the banner says it waits for open orders.
6. Void or pay the order, close the shift, and leave the PC alone for 15 minutes.
   Expected: the POS closes, installs silently and opens again within about a minute. Settings shows
   `Installed: v0.3.1`. **Platform > POS updates** shows the till on v0.3.1 after its next check-in.
7. Postpone: publish `0.3.2` the same way, sign in as a manager and press **Postpone**.
   Expected: "Postponed until <tomorrow, same time>"; after 3 presses the button disappears.

Only `localhost` may use `http://`; every real download URL must be `https://`.

## 6. Releasing a new version to restaurants

1. Set the version in `apps/pos/package.json` (always higher than the last one), merge to `main`.
2. Tag and push: `git tag pos-v0.4.0; git push origin pos-v0.4.0`. The **Release POS installer**
   workflow builds (and, once the certificate is set up, signs) the installer and makes a draft GitHub release.
3. Publish the GitHub release. Copy the `.exe` URL and SHA-512 from the workflow log.
4. **Platform > POS updates** > Publish release, **Send to 10%**.
5. Next day: check the till table (are the 10% on the new version? any restaurant complaining?).
   Raise to 50%, then 100%.

**If a release is bad:** set it to **0%** (or Deactivate). Tills that have not installed it stay on the old version.
Tills cannot be downgraded automatically, so for tills that already installed it, release a fixed version
with a higher number (for example 0.4.1, built from the last good code) at 100%.

## 7. Before the first real restaurant

| Must do | Why |
| --- | --- |
| Put installers where tills can download them without logging in | If the GitHub repository is private, its release files need a GitHub login and tills cannot download them. Use a public bucket (DigitalOcean Spaces or Cloudflare R2) or a public releases repository, with `https://` |
| Buy the code-signing certificate (planned: SSL.com OV + eSigner) and sign every installer | Turns on the publisher check, removes the SmartScreen warning on first install. Once tills run a signed POS, **every later update must be signed by the same publisher**, or tills refuse it |
| Install on each till as the Windows user that runs the POS | A per-user install belongs to one Windows account |

## 8. Errors and what to do

| You see | Do this |
| --- | --- |
| Banner: "failed to install 3 times" | Check the till's audit log for `pos.update_failed`. Try **Install now** once while watching. If the installer fails, publish a fixed version |
| Settings: "Downloaded update failed checksum verification" | The SHA-512 in Platform > POS updates does not match the file. Copy it again from `latest.yml` and publish under a new version |
| Settings: "The update is not validly signed" / "signed by ..." | The installer was not signed with the company certificate. Sign it and publish it as a new version |
| Settings: "Could not download update (404)" | Wrong URL, or the file is not public. Open the URL in a private browser window: it must download without logging in |
| The POS did not open again after an update at night | Rare (the installer failed after the POS closed). Open DineFlow POS from the desktop shortcut; data is kept, and the till tries again later |
| No Windows notification appears | Windows Settings > System > Notifications: notifications on, and DineFlow POS allowed; Focus / Do not disturb off. The banner and **Update ready** badge still show |
| Windows asks for an administrator during an update | That till still has the old per-machine install: do section 4 once |
