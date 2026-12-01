#!/usr/bin/env bash
# Copy the daily backups off the server, to any S3-compatible storage (AWS S3 in Mumbai, Cloudflare R2, Backblaze B2…)
# or Google Drive, with rclone. Set up once:  sudo apt install rclone && rclone config   (name the remote "offsite")
# Then run nightly:  sudo crontab -e   and add:   30 3 * * * bash /path/to/repo/deploy/offsite-backup.sh >> /var/log/grm-offsite.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
TARGET="${OFFSITE_TARGET:-offsite:grm-backups}"
VOL=$(docker volume inspect --format '{{ .Mountpoint }}' "$(basename "$(pwd)")_ngrm-data")
rclone copy "$VOL/backups" "$TARGET" --create-empty-src-dirs
echo "$(date -Is) copied backups to $TARGET"
