#!/usr/bin/env bash
# Put a backup back in place of the live database.  sudo bash deploy/restore.sh ngrm-2027-01-15T02-00-00-000Z.sqlite
# The current database is kept beside it as ngrm.sqlite.before-restore, in case you need it.
set -euo pipefail
cd "$(dirname "$0")"
NAME="${1:-}"
if [ -z "$NAME" ]; then echo "Which backup? These are on the server:"; docker compose run --rm --no-deps -T app ls -1 /data/backups | grep '^ngrm-'; exit 1; fi
docker compose stop app
docker compose run --rm --no-deps -T app sh -c "test -f /data/backups/$NAME && cp /data/ngrm.sqlite /data/ngrm.sqlite.before-restore && rm -f /data/ngrm.sqlite-wal /data/ngrm.sqlite-shm && cp /data/backups/$NAME /data/ngrm.sqlite && cp -n /data/backups/uploads/* /data/uploads/ 2>/dev/null; echo restored"
docker compose start app
echo "Restored $NAME. Sign in and check."
