#!/usr/bin/env bash
# Përditësim automatik: kontrollon GitHub-in dhe, vetëm nëse ka kod të ri,
# nis update.sh (backup + rindërtim i kudalim-web). Prek VETËM kudalim.
set -euo pipefail
exec 9>/var/lock/kudalim-auto-update.lock
flock -n 9 || exit 0
cd /opt/kudalim
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "$(date '+%F %T') kod i ri: $(git rev-parse --short origin/main)"
  bash /opt/kudalim/deploy/update.sh
  echo "$(date '+%F %T') u përditësua"
fi
