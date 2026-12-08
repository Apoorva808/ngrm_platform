#!/bin/bash
# Sets up the GRM pilot by itself on a new Ubuntu 22.04 or 24.04 server, with no SSH needed.
# Works on DigitalOcean, AWS, Azure, Google Cloud and Oracle Cloud (including its Always Free Arm machines).
# Paste this whole file into the "User data" (also called "cloud-init" or "startup script") box when you
# create the server, after filling in the six lines below. Then point your domain's DNS at the server's IP.
# HTTPS starts on its own once the DNS has reached the server (usually minutes, sometimes a few hours).
# Progress is written to /var/log/grm-setup.log on the server.

export DOMAIN="graduatereadinessmission.com"   # the web address, without https://
export ORG_NAME="Navdrishti"              # who runs the pilot, shown on the privacy notice
export PRIVACY_CONTACT="privacy@graduatereadinessmission.com"   # email students can write to about their data (set up forwarding to your inbox)
export ADMIN_EMAIL="you@example.in"       # becomes the first admin account
export ADMIN_NAME="Your Name"
export ADMIN_PASSWORD="choose a temporary passphrase"  # for your first sign-in only; you must change it then
export SIGNUP_DOMAINS=""                  # e.g. "college1.edu.in,college2.ac.in"; empty allows any email

# Email, optional now; it can be added later in deploy/.env. Fill MAIL_FROM and one key.
export MAIL_FROM="no-reply@graduatereadinessmission.com"   # the domain must be verified with the email provider first; leave the keys empty until then
export BREVO_API_KEY=""
export RESEND_API_KEY=""

touch /var/log/grm-setup.log && chmod 600 /var/log/grm-setup.log
exec >>/var/log/grm-setup.log 2>&1
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -y && apt-get install -y git curl
# A small swap file, so the build does not run out of memory on a 1 GB server.
if [ ! -f /swapfile ]; then fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
ufw allow 22/tcp || true; ufw allow 80/tcp || true; ufw allow 443/tcp || true
# Oracle Cloud's Ubuntu images block everything but SSH with iptables; open the web ports before that block and keep it after a restart.
if iptables -L INPUT --line-numbers -n | grep -q REJECT; then
  n=$(iptables -L INPUT --line-numbers -n | awk '/REJECT/{print $1; exit}')
  iptables -I INPUT "$n" -p tcp --dport 443 -j ACCEPT
  iptables -I INPUT "$n" -p tcp --dport 80 -j ACCEPT
  netfilter-persistent save || true
fi
[ -d /opt/grm ] || git clone https://github.com/Apoorva808/ngrm_platform /opt/grm
cd /opt/grm
bash deploy/setup.sh </dev/null
# Daily: update the operating system's security patches automatically.
apt-get install -y unattended-upgrades && dpkg-reconfigure -f noninteractive unattended-upgrades || true
echo "GRM setup finished $(date)"
