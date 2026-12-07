#!/usr/bin/env bash
set -euo pipefail
cd /opt/kudalim && git pull -q
cd deploy && /usr/local/bin/kudalim-backup && docker compose up -d --build web && docker image prune -f --filter label=com.docker.compose.project=kudalim >/dev/null
