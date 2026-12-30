# POS automatic updates

When Balasuriya Group releases a new DineFlow POS version, every restaurant's till downloads it and
installs it by itself, at a moment when nobody is selling. Nobody at the restaurant has to click
anything. This page explains how it works, how to test it, and what to do when it fails.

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

## 2. One-time: reinstall tills that have the old per-machine POS

Only PCs where DineFlow POS was installed **before 13 December 2026** (developer PCs, test tills).

1. Make sure the till has no unsent orders (Settings shows the outbox; it must be 0) and press **Back up now**.
2. Windows Settings > Apps > DineFlow POS > Uninstall. The data in `%APPDATA%\DineFlow POS` is kept.
3. Run the new `DineFlow-POS-Setup-<version>.exe`. No admin prompt appears. It opens by itself.
4. Expected: the till is still paired, staff can sign in, open orders and history are there.

## 3. Test an automatic update end to end (one Windows PC)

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

## 4. Releasing a version

See [releases.md](../releases.md). Install each till as the Windows user that runs the POS: the installation belongs to one Windows account.

## 5. Errors and what to do

| You see | Do this |
| --- | --- |
| Banner: "failed to install 3 times" | Check the till's audit log for `pos.update_failed`. Try **Install now** once while watching. If the installer fails, publish a fixed version |
| Settings: "Downloaded update failed checksum verification" | The SHA-512 in Platform > POS updates does not match the file. Copy it again from `latest.yml` and publish under a new version |
| Settings: "The update is not validly signed" / "signed by ..." | The installer was not signed with the company certificate. Sign it and publish it as a new version |
| Settings: "Could not download update (404)" | Wrong URL, or the file is not public. Open the URL in a private browser window: it must download without logging in |
| The POS did not open again after an update at night | Rare (the installer failed after the POS closed). Open DineFlow POS from the desktop shortcut; data is kept, and the till tries again later |
| No Windows notification appears | Windows Settings > System > Notifications: notifications on, and DineFlow POS allowed; Focus / Do not disturb off. The banner and **Update ready** badge still show |
| Windows asks for an administrator during an update | That till still has the old per-machine install: do section 2 once |
