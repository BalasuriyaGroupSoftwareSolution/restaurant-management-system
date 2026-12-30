# Release a new version

First get the change into `main` with green CI. Then release only the parts that changed.

| Part | How it reaches users |
| --- | --- |
| Cloud, back office, website, website till | `deploy.ps1`; tablets update by themselves when the till is free |
| Windows till | Installer on your server, then **Platform > POS updates** |
| Android app | New APK, installed by hand. Rarely needed: the till inside it updates with the website |

Update the cloud before the tills. Older tills keep working with a newer cloud.

## Cloud

1. **Platform > Backups > Run backup now**, and wait for Completed.
2. Try the version on a test server first if it changes the database.
3. On the PC that deploys:

```powershell
git switch main; git pull
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Domain dineflow.lk -Server 203.0.113.10
```

**Expected:** the last line is `Live: https://app.dineflow.lk`. Database changes run by themselves.

**To go back:** `git switch --detach <last good commit>` and run the same command. This works only if the newer version did not change the database; otherwise restore the backup too ([operations.md](operations.md)).

## Windows till

1. Set the version in `apps/pos/package.json` (always higher), and merge.
2. Tag it. The tag must be `pos-v` plus the same version:

```powershell
git switch main; git pull
git tag pos-v1.0.0
git push origin pos-v1.0.0
```

3. The GitHub workflow **Release POS installer** tests and builds `DineFlow-POS-Setup-1.0.0.exe`, prints its SHA-512, and makes a draft release. Download the `.exe`.
4. Put it on your server. GitHub is private, so tills cannot download from there:

```powershell
scp .\DineFlow-POS-Setup-1.0.0.exe root@203.0.113.10:/opt/dineflow/downloads/
```

5. Open `https://dineflow.lk/downloads/DineFlow-POS-Setup-1.0.0.exe` in a private window. It must download.
6. **Platform > POS updates > Publish release:** that address, the SHA-512, and **Send to 10%**. Next day 50%, then 100%.

New restaurants use the same download link. If a release is bad, set it to 0% and publish a fixed, higher version. More: [Windows till updates](guides/pos-auto-update.md).

### Code signing

Without a certificate Windows warns "Windows protected your PC" at the first install.

1. Buy an **OV code signing certificate** from a provider that accepts Sri Lankan companies. SSL.com with eSigner was the choice in December 2026; Microsoft's own service did not accept Sri Lankan companies.
2. The workflow today signs with a `.pfx` file: GitHub secrets `WIN_CSC_LINK` (the file as base64) and `WIN_CSC_KEY_PASSWORD`. eSigner gives no `.pfx`, so a developer must add SSL.com's CodeSignTool step to `.github/workflows/release-pos.yml`.
3. After the first signed release, every later one must be signed by the same publisher, or tills refuse it.

## Android app

1. Raise `appVersionCode` and `appVersionName` in `apps/till-android/app/build.gradle`, and merge.
2. Once: add the GitHub secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` from the signing key that was handed over.
3. **Actions > Release Android till app > Run workflow.** Download the APK from the run.
4. Copy it to the server as above, and open the link on each tablet.

Always sign with the **same key**. With another key, Android refuses the update, and removing the app loses sales that have not uploaded.
