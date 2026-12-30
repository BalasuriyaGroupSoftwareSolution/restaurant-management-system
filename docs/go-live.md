# Put DineFlow online

Seven steps, in order, on a Windows PC in PowerShell. The examples use `dineflow.lk` and the server address `203.0.113.10`. Replace both with your own.

The server costs about USD 29.55 a month before tax. The PC needs the developer set-up ([developer-setup.md](developer-setup.md), parts 1 and 2).

## 1. Get the final code

```powershell
cd C:\dev\BalasuriyaGroup\dineflow
git switch main
git pull
```

**Expected:** `git status` says the working tree is clean, and GitHub shows green checks on `main`.

## 2. Open the accounts

Use the company's name and a shared company email.

| What | Choose | USD a month | Keep for step 3 |
| --- | --- | --- | --- |
| Domain | Any registrar | Yearly fee | The name |
| Server | [DigitalOcean Droplet](https://www.digitalocean.com/pricing/droplets), Bangalore (BLR1), Marketplace image "Docker", 2 GiB / 1 vCPU, weekly backups on | 12.00 + 2.40 | Its IP address |
| Database | [DigitalOcean Managed PostgreSQL 17](https://www.digitalocean.com/pricing/managed-databases), BLR1, 1 GiB | 15.15 | Host, port, user, password, CA certificate |
| File storage | [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/), one private bucket called `dineflow`, location Asia-Pacific | Free up to 10 GB | Account ID, access key ID, secret access key |
| Email sending | Any SMTP provider, with your domain verified | Depends | SMTP host, user, password |
| Alert | DigitalOcean Uptime, one check | First one free | Nothing |

Five settings matter:

1. **Server sign-in.** Run `ssh-keygen -t ed25519` and press Enter at each question. Then `Get-Content $HOME\.ssh\id_ed25519.pub`, and paste that line into the Droplet's SSH key box.
2. **Server firewall.** Allow incoming ports 22, 80 and 443 only.
3. **Database.** Create a database called `dineflow`. Under trusted sources, allow only the Droplet.
4. **Domain.** Add four A records that point to the server: `@`, `www`, `app` and `api`.
5. **Storage key.** In Cloudflare: R2 object storage > Overview > Manage API tokens. Create an Account API token with **Object Read & Write**, for the `dineflow` bucket only. The secret is shown once.

**Expected:** `nslookup api.dineflow.lk` shows your server's address.

## 3. Fill in the settings

```powershell
powershell -ExecutionPolicy Bypass -File deploy\setup.ps1 -Domain dineflow.lk
notepad deploy\prod.env
```

The script makes the security secrets and lists what you still have to fill in:

| Lines | Value |
| --- | --- |
| `COMPANY_NAME`, `COMPANY_REGISTRATION`, `COMPANY_ADDRESS`, `COMPANY_PHONE`, `COMPANY_EMAIL` | Your company as registered. Shown on the website and its Terms, Privacy and Refund pages |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` | From the database page |
| `AWS_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| `AWS_ACCESS_KEY`, `AWS_SECRET_KEY` | From Cloudflare R2 |
| `EMAIL_HOST`, `EMAIL_USER`, `EMAIL_PASSWORD` | From the email provider |
| `PLATFORM_PAYMENT_INSTRUCTIONS` | Your bank details, shown to restaurant owners |

- Set `PLATFORM_SIGNUP_MODE=invite` if only you should create restaurants. With `trial`, anyone can start a 14-day trial.
- Save the database's CA certificate as `deploy\db-ca.crt`.
- Keep a copy of `prod.env` in the company's password manager. Git ignores both files. Never send them by chat or email.

## 4. Put DineFlow on the server

Start Docker Desktop, then:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 -Domain dineflow.lk -Server 203.0.113.10
```

This builds DineFlow, copies it, turns on HTTPS and creates the database tables. **Expected:** the last line is `Live: https://app.dineflow.lk`. If not, the script prints the log with the reason.

Sign up at `https://app.dineflow.lk`, confirm the email, then make yourself the platform admin:

```powershell
ssh root@203.0.113.10 "cd /opt/dineflow && docker compose exec -T api node dist/platform/cli/grant-platform-admin.js you@example.com SUPER"
```

Then set the real prices in **Platform > Plans**, and read `https://dineflow.lk/terms`, `/privacy` and `/refunds` once with your real company details in them.

## 5. Prove that backups and alerts work

1. **Platform > Backups**: run a backup. **Expected:** Completed, method `pg_dump`.
2. Download it as `backup.sql.gz`, and restore it into a test database on your PC:

```powershell
docker run -d --name restore-test -e POSTGRES_PASSWORD=test postgres:17
docker cp .\backup.sql.gz restore-test:/tmp/b.sql.gz
docker exec restore-test sh -c "gunzip -c /tmp/b.sql.gz | psql -q -U postgres"
docker exec restore-test psql -U postgres -c "select name from tenant"
docker rm -f restore-test
```

**Expected:** your restaurant names. A message that the role `doadmin` does not exist is harmless.

3. In DigitalOcean Uptime, add a check on `https://api.dineflow.lk/health` with an email alert. It fails if the database, Redis or file storage is down.

Backups run every night at 01:00 Sri Lanka time and are kept for 30 days.

## 6. Turn on PayHere (optional)

Until this is done, restaurants pay by bank transfer and you record the payment by hand.

PayHere [asks for](https://support.payhere.lk/application-process) Terms, Privacy and Refund pages and your business details on the website. They are there after step 4; have your lawyer check them first.

**Test account first**

1. Create a [sandbox account](https://support.payhere.lk/sandbox-and-testing). It is separate from the live one.
2. **Integrations:** add the domain `api.dineflow.lk`. Copy the Merchant ID and Merchant Secret.
3. **Settings > API Keys:** create a key with the **Automated Charging API** permission. Copy the App ID and App Secret.
4. In `deploy\prod.env` remove the `#` from the seven `PAYHERE_` lines and fill them in, with `PAYHERE_MODE=sandbox`. Both URLs are `https://app.dineflow.lk/billing`.
5. Run the step 4 command again. For a test restaurant, issue an invoice in **Platform**, then pay it on its **Billing** page.

| Test | Card | Expected |
| --- | --- | --- |
| Payment works | Visa 4916217501611292 | Invoice Paid, subscription Active |
| Automatic renewal | Wait about a minute | A second payment appears |
| Payment refused | Visa 4024007194349121 | Invoice stays open |
| Cancel | Cancel the restaurant in Platform | PayHere shows it cancelled |

**Then live**

1. Apply on the **Plus** plan. The free Lite plan [has no recurring payments](https://www.payhere.lk/fees/). Plus allows up to LKR 250,000 per payment.
2. Add the live domain, and wait for approval.
3. Email support@payhere.lk and ask them to allow your server's address. Without this DineFlow cannot cancel a live subscription.
4. Cancel every sandbox subscription. Put the live values in `prod.env`, set `PAYHERE_MODE=live`, and deploy.
5. Make one small real payment before you tell customers.

## 7. Set up and test the tills

Create a separate till in **Tills** for every device.

| Device | Install |
| --- | --- |
| Windows PC | The installer ([releases.md](releases.md)), then the cloud address `https://api.dineflow.lk` and the code |
| Android tablet | Upload the APK to `/opt/dineflow/downloads`, open its link on the tablet, type `app.dineflow.lk` and the code ([guide](guides/android-till.md)) |
| Any other tablet | Open `https://app.dineflow.lk/till/`, add it to the Home Screen, and always open it from there ([guide](guides/website-till.md)) |

On each device, with the real printer and the restaurant's real Wi-Fi:

| Do this | Expected |
| --- | --- |
| Pair, sign in, open a shift, sell one item | The receipt prints and the sale is in **Orders** within a minute |
| Turn Wi-Fi off and sell three items | Each sale is saved |
| Close the till fully and open it again, still offline | It opens and you can sell |
| Turn Wi-Fi on | All sales arrive once, with no gaps in receipt numbers |
| Restart the device while offline, then reconnect | No sale is missing |
| Send an order to the kitchen | The ticket prints, or shows on the kitchen screen |
| Close the shift and count the cash | The expected cash matches |

Clearing a tablet browser's data, or removing the app, deletes sales that have not uploaded. Always reconnect first.

## Ready to open

- [ ] The backup was restored correctly
- [ ] The alert email arrived
- [ ] Every till and printer passed step 7
- [ ] The real company details show on the website, and a lawyer checked the three pages
- [ ] Real plan prices are set
- [ ] The tax adviser checked the receipt, tax invoice and credit note
- [ ] Two directors can open the password manager
- [ ] All staff know that DineFlow is not IRD-approved
