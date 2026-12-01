#!/usr/bin/env bash
# Update the pilot to the latest code. A backup is made first.  sudo bash deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")"
echo "Making a backup before the update…"
docker compose exec -T app node -e "const {open}=require('./server/db');const b=require('./server/backup').makeBackups(open());console.log('Backup:', b.run().name)"
git -C .. pull --ff-only
docker compose up -d --build
echo "Updated. Health:"; sleep 15; docker compose exec -T app node -e "fetch('http://localhost:3000/api/health').then(r=>r.json()).then(j=>console.log(j))"
