#!/usr/bin/env bash
# One-time setup of the GRM pilot on a fresh Ubuntu 22.04 or 24.04 server.
# Run from inside the repository:  sudo bash deploy/setup.sh
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker…"
  curl -fsSL https://get.docker.com | sh
fi

if [ -f .env ]; then
  echo "deploy/.env already exists. To start again, move it away first. Starting the existing setup…"
else
  # Answers already given as settings (for example by deploy/cloud-init.sh, with no one at a keyboard) are used as they are.
  ask() { local v; read -r -p "$1: " v; while [ -z "$v" ]; do read -r -p "$1 (needed): " v; done; printf '%s' "$v"; }
  echo "Answer a few questions. They go into deploy/.env on this server only."
  DOMAIN=${DOMAIN:-}; ORG_NAME=${ORG_NAME:-}; PRIVACY_CONTACT=${PRIVACY_CONTACT:-}; ADMIN_EMAIL=${ADMIN_EMAIL:-}; ADMIN_NAME=${ADMIN_NAME:-}
  [ -n "$DOMAIN" ] || DOMAIN=$(ask "Web address for the pilot, without https:// (its DNS must already point at this server), e.g. pilot.navdrishti.in")
  [ -n "$ORG_NAME" ] || ORG_NAME=$(ask "Who runs the pilot (shown on the privacy notice), e.g. NAVDRISHTI")
  [ -n "$PRIVACY_CONTACT" ] || PRIVACY_CONTACT=$(ask "Email students can write to about their data")
  [ -n "$ADMIN_EMAIL" ] || ADMIN_EMAIL=$(ask "Your email (becomes the first admin account)")
  [ -n "$ADMIN_NAME" ] || ADMIN_NAME=$(ask "Your full name")
  if [ -z "${SIGNUP_DOMAINS+x}" ]; then read -r -p "Student email domains allowed to sign up, comma-separated (leave empty to allow any): " SIGNUP_DOMAINS; fi
  ADMIN_PASSWORD=${ADMIN_PASSWORD:-$(openssl rand -hex 8)}
  SESSION_SECRET=$(openssl rand -hex 32)
  umask 077
  cat > .env <<ENV
DOMAIN=$DOMAIN
PUBLIC_URL=https://$DOMAIN
ORG_NAME=$ORG_NAME
PRIVACY_CONTACT=$PRIVACY_CONTACT
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_NAME=$ADMIN_NAME
ADMIN_PASSWORD=$ADMIN_PASSWORD
SESSION_SECRET=$SESSION_SECRET
DEMO_MODE=false
SIGNUP=on
SIGNUP_DOMAINS=$SIGNUP_DOMAINS
BACKUP_KEEP_DAYS=14
# Email (needed for guardian emails, invitations and forgotten passwords). Fill in one provider, then: docker compose up -d
${MAIL_FROM:+MAIL_FROM=$MAIL_FROM}
${BREVO_API_KEY:+BREVO_API_KEY=$BREVO_API_KEY}
${RESEND_API_KEY:+RESEND_API_KEY=$RESEND_API_KEY}
# MAIL_FROM=no-reply@$DOMAIN
# BREVO_API_KEY=
# RESEND_API_KEY=
# Optional AI wording and proof first look:
# GEMINI_API_KEY=
ENV
  echo
  echo "Your first sign-in: $ADMIN_EMAIL with the password  $ADMIN_PASSWORD"
  echo "Write it down now. You will be asked to choose your own password straight away."
  echo
fi

docker compose up -d --build
echo "Starting. In a minute, open https://$(grep '^DOMAIN=' .env | cut -d= -f2) and sign in."
echo "Check health any time:  curl -s https://$(grep '^DOMAIN=' .env | cut -d= -f2)/api/health"
