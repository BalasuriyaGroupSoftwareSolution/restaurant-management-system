# Run DineFlow every day

For the person who looks after the service. First set-up: [go-live.md](go-live.md).

## Checks

| When | Check | Where |
| --- | --- | --- |
| Every morning | Last night's backup says Completed | **Platform > Backups**. SUPER admins also get an email if it fails |
| Every morning | Restaurants past due, and tills that have not uploaded for a day | **Platform > Restaurants** |
| Every day (each restaurant) | Blocked invoice requests, and documents waiting for filing. The legal limit is 28 days | **Tax invoices** |
| Every week | Disk, memory and errors | DigitalOcean graphs; log command below |
| Every month | Restore a backup into a test database | [go-live.md](go-live.md), step 5 |
| Every month | Server security updates | `ssh root@<server> "apt update && apt upgrade -y"`, then restart outside opening hours |
| Every month | IRD news on RAMIS and section 64B | ird.gov.lk only |
| Every year | Renew the domain and the code-signing certificate | |

## Commands on the server

Everything is in `/opt/dineflow`. Sign in with `ssh root@<server>`, then `cd /opt/dineflow`.

| To | Run |
| --- | --- |
| See what is running | `docker compose ps` |
| Read the API's log | `docker compose logs --tail 100 api` |
| Restart the API | `docker compose restart api` |
| Restart everything | `docker compose up -d --force-recreate` |
| Check free space | `df -h` |
| Remove old versions of the program | `docker image prune -a` (keeps the running one) |
| Check health | Open `https://api.<domain>/health` |

Settings are in `deploy\prod.env` on the PC that deploys. Change them there and run the deploy command, not on the server: the next deploy replaces the server's copy.

## Jobs that run by themselves (Sri Lanka time)

| Job | When |
| --- | --- |
| Subscription status and reminder emails | 00:30 every day |
| Backup of the database and tax documents | 01:00 every day |
| Waiting invoice requests | Every 5 minutes |
| Marketing emails | Every 10 minutes |
| Meal plan renewals | Every hour |
| Birthday and win-back emails | From 09:00 every day |

## Backups

| What | Copy | To get it back |
| --- | --- | --- |
| Database | Every night in Cloudflare R2, 30 days. DigitalOcean also keeps 7 days | Below |
| Tax documents | Every night in R2 | **Platform > Backups > Download** |
| Photos | In R2 only | Upload again. Turn on a second copy in Cloudflare if this matters |
| Tills | Encrypted copy on each till; unsent sales stay there | Never wipe a till with unsent sales |
| Settings and keys | Password manager | Copy `prod.env` back |

**Restore the live database**

1. Stop the API: `docker compose stop api`. Tills keep selling.
2. In DigitalOcean, either restore to a point in time, or make a new database and load the downloaded file: `gunzip -c backup.sql.gz | psql "<connection address>"`.
3. Put the new address in `deploy\prod.env` and deploy.
4. Tills send again what the cloud had not confirmed. Sales the cloud had confirmed after the backup are not sent again, so a point-in-time restore loses less.

**Replace a lost server:** make a new Droplet as in [go-live.md](go-live.md), point the four DNS records to it, allow it in the database's trusted sources, and deploy. The database and files are not on the server. The till installers in `/opt/dineflow/downloads` must be uploaded again.

## When something goes wrong

| Situation | Do first |
| --- | --- |
| Back office does not open | `docker compose ps`, then the API log. Tills keep selling |
| `/health` fails | The answer names the part that is down: database, Redis, disk or storage |
| Disk is full | `docker image prune -a`, then check `downloads` for old installers |
| Emails do not arrive | The email provider's log; is the domain still verified? |
| A bad Windows till version | Set it to 0% in **Platform > POS updates**, publish a fixed, higher version |
| A bad cloud version | [releases.md](releases.md), "To go back" |
| Lost or stolen till | **Tills > Report lost or stolen**. Its key stops working at once |
| A restaurant says "Sales stay saved on this till" | It is suspended. Record the payment or press **Reactivate** |
| Suspected leak of data or a key | Change the keys below, read the audit log, ask the lawyer about telling the restaurants |

## Changing keys

Do this when a person with access leaves, or a PC is lost.

1. Remove their GitHub, DigitalOcean, Cloudflare and password manager access.
2. Remove their line from `/root/.ssh/authorized_keys` on the server.
3. Make new database, R2 and email passwords in those services, put them in `prod.env`, and deploy.
4. New `JWT_*` values sign everyone out of the back office, which is safe. Tills stay paired.

Do not change the Android signing key: installed apps could not be updated.

## Growing

Watch memory and CPU in DigitalOcean. When either stays above 70%, choose a bigger Droplet or database size; both are a setting and a short restart. DineFlow has not been load tested, so add restaurants a few at a time and watch.
