#!/usr/bin/env bash
# Kopja e natës: databaza + fotot, mbahen 14 ditë.
set -euo pipefail
cd /opt/kudalim/deploy
mkdir -p /opt/backups && chmod 700 /opt/backups
T=$(date +%Y%m%d-%H%M)
docker compose exec -T db pg_dump -U postgres kudalim | gzip > /opt/backups/kudalim-$T.sql.gz
docker run --rm -v kudalim_kudalim-uploads:/u:ro -v /opt/backups:/b alpine tar czf /b/kudalim-foto-$T.tar.gz -C /u . 2>/dev/null || true
find /opt/backups -name 'kudalim-*' -mtime +14 -delete
echo "$(date) OK kudalim-$T"
