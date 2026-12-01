# Hosting the GRM pilot in India

This folder runs the live pilot on one server in an Indian data centre: the GRM app, plus Caddy for HTTPS.
The database, proof files and daily backups stay on that server's disk.

One small server is enough for the pilot (10 colleges, a few thousand students): 2 GB memory, 1 or 2 processors,
25 GB disk or more, Ubuntu 22.04 or 24.04. Any provider with an Indian region works, for example AWS Lightsail or EC2
(Mumbai or Hyderabad), DigitalOcean (Bangalore), Microsoft Azure (Central India, Pune), Google Cloud (Mumbai or Delhi)
or E2E Networks. Check each provider's current price before you choose.

## 1. Before you start

- **A server** as above, with ports 80 and 443 open to the internet and 22 for you.
- **A web address**, such as `pilot.navdrishti.in`. In your domain's DNS, add an `A` record pointing it at the server's
  public IP address. Wait until `ping pilot.navdrishti.in` shows that address.
- **Email** (strongly recommended): an account with Brevo or Resend, with your domain verified there (they show the DNS
  records to add). Email sends guardians their consent link, invitations to people you add, and forgotten-password links.
  Without it, those links are shown on screen to be shared by hand.


## Easiest: no SSH, set it up while creating the server

Most providers (DigitalOcean, AWS Lightsail, Azure, Google Cloud, E2E Networks) have a "User data", "cloud-init" or "startup script" box on the page where you create a server. Open `deploy/cloud-init.sh`, fill in the lines at the top (domain, your name and email, a temporary password for your first sign-in, and the email key if you have it), and paste the whole file into that box. Choose Ubuntu 24.04 and a data centre in India (DigitalOcean Bangalore, or Mumbai at the others). The server installs everything by itself. Then add an A record for your domain pointing at the server's IP. Once the DNS reaches it, open `https://your-domain` and sign in with the temporary password; you will be asked to choose your own. If something does not start, the log is `/var/log/grm-setup.log` on the server.

## 2. Set it up (about 10 minutes)

Connect to the server, then:

```bash
git clone https://github.com/Apoorva808/ngrm_platform.git
cd ngrm_platform
sudo bash deploy/setup.sh
```

It installs Docker if needed, asks six questions (web address, who runs the pilot, privacy contact email, your email
and name, and optionally the college email domains students must use), writes `deploy/.env`, and starts everything.
It prints your first admin password once. Open `https://your-address`, sign in, and choose your own password.

To add email afterwards, edit `deploy/.env` (uncomment `MAIL_FROM` and one API key), then `cd deploy && sudo docker compose up -d`.

## 3. Before students arrive

1. Admin page: add each pilot college, then add or approve mentors and placement cells.
2. Read `/privacy.html` and get it reviewed. Edit `public/privacy.html` if anything differs from how you run the pilot.
3. Set up an uptime check: any free monitoring service, pointed at `https://your-address/api/health`. It answers
   `"ok": true` when the database is working, and `"backupOverdue": true` if no backup was made in the last 26 hours.
4. Copy backups off the server (step 5). A failed disk takes the backups on it too.
5. Try the whole path yourself with a test student, including an under-18 student and their guardian link.

## 4. Everyday running

| Task | Command (from the repository folder) |
|---|---|
| See if it is running | `cd deploy && sudo docker compose ps` |
| Read the log | `cd deploy && sudo docker compose logs --tail 100 app` |
| Update to the latest code (backs up first) | `sudo bash deploy/update.sh` |
| Make a backup now | Admin page, Backups, "Back up now" |
| Restore a backup | `sudo bash deploy/restore.sh` (lists them), then `sudo bash deploy/restore.sh <name>` |
| Restart | `cd deploy && sudo docker compose restart app` |

## 5. Backups

The app makes a full copy of the database every day, and mirrors new proof files, into `/data/backups` inside its
volume. It keeps 14 days (set `BACKUP_KEEP_DAYS` in `deploy/.env`). To also keep copies elsewhere:

```bash
sudo apt install rclone
sudo rclone config        # add a remote named "offsite": S3 in an Indian region, Cloudflare R2, Backblaze B2 or Google Drive
sudo bash deploy/offsite-backup.sh    # test it once
sudo crontab -e           # then add:  30 3 * * * bash /home/ubuntu/ngrm_platform/deploy/offsite-backup.sh >> /var/log/grm-offsite.log 2>&1
```

Backups contain personal data: keep the off-server copy in India where you can, restrict who can open it, and delete
it when the pilot's retention period ends. Also turn on your provider's disk snapshots if it offers them.

## 6. If something goes wrong

- **The site does not open.** `sudo docker compose ps` in `deploy/`: both `app` and `caddy` should be "running". If
  Caddy cannot get a certificate, the DNS record is wrong or ports 80 and 443 are closed; see `docker compose logs caddy`.
- **The app will not start.** `docker compose logs app` says why. In live mode it refuses to start without
  `ORG_NAME`, `PRIVACY_CONTACT` and a strong `SESSION_SECRET`, and with `DEMO_MODE=true`.
- **A data breach is suspected.** Under the DPDP Act and Rules you must inform the Data Protection Board and the
  affected people. Write down what happened and when, take the server off the internet if needed, and get legal advice.
