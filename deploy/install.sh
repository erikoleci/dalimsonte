#!/usr/bin/env bash
# Instalon Ku Dalim Sonte pranë POS-it në të njëjtin server (databazë e re, bosh).
#   KUDALIM_DOMAIN=dalimsonte.com ADMIN_PASSWORD=... bash install.sh
set -euo pipefail
DIR=/opt/kudalim
[ "$(id -u)" = 0 ] || { echo "Ekzekutojeni si root"; exit 1; }
: "${KUDALIM_DOMAIN:?Jepni KUDALIM_DOMAIN}"
command -v docker >/dev/null && command -v nginx >/dev/null || { echo "Mungon docker/nginx (instaloni më parë POS-in)."; exit 1; }

echo "==> 1/5 Kodi"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull -q; else git clone -q https://github.com/erikoleci/dalimsonte.git "$DIR"; fi
cd "$DIR/deploy"

echo "==> 2/5 Fjalëkalimet dhe çelësat (krijohen një herë, ruhen vetëm në server)"
if [ ! -f .env ]; then
  umask 077
  rnd() { openssl rand -hex 32; }
  b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
  JWT_SECRET=$(rnd)
  jwt() { local h p; h=$(printf '{"alg":"HS256","typ":"JWT"}' | b64); p=$(printf '{"role":"%s","iss":"kudalim"}' "$1" | b64); printf '%s.%s.%s' "$h" "$p" "$(printf '%s' "$h.$p" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64)"; }
  {
    echo "KUDALIM_DOMAIN=$KUDALIM_DOMAIN"
    echo "DB_ADMIN_PASSWORD=$(rnd)"
    echo "AUTHENTICATOR_PASSWORD=$(rnd)"
    echo "JWT_SECRET=$JWT_SECRET"
    echo "SERVICE_JWT=$(jwt service_role)"
    echo "ANON_JWT=$(jwt anon)"
    echo "ADMIN_SESSION_SECRET=$(rnd)"
  } > .env
fi
sed -i "s|^KUDALIM_DOMAIN=.*|KUDALIM_DOMAIN=$KUDALIM_DOMAIN|" .env
if [ -n "${ADMIN_PASSWORD:-}" ]; then
  # thonjëza të njëfishta: docker compose e lexon fjalë për fjalë (pa zëvendësime me $)
  case "$ADMIN_PASSWORD" in *"'"*) echo "Fjalëkalimi i adminit s'mund të ketë thonjëzën '"; exit 1;; esac
  { grep -v '^ADMIN_PASSWORD=' .env; printf "ADMIN_PASSWORD='%s'\n" "$ADMIN_PASSWORD"; } > .env.new && mv .env.new .env && chmod 600 .env
fi

echo "==> 3/5 Databaza, PostgREST dhe faqja (projekt Docker 'kudalim')"
docker compose up -d --build
for i in $(seq 1 60); do curl -fsS -o /dev/null http://127.0.0.1:3003/healthz && break; sleep 2; done
curl -fsS -o /dev/null "http://127.0.0.1:3003/rest/v1/events?select=id&limit=1" && echo "Faqja dhe databaza punojnë." || { echo "Nuk u ndez"; docker compose logs --tail 30; exit 1; }

echo "==> 4/5 Nginx: vetëm një skedar i ri për $KUDALIM_DOMAIN"
SITE=/etc/nginx/sites-available/kudalim
if [ -f "$SITE" ] && grep -q "listen 443" "$SITE"; then echo "Konfigurimi me HTTPS ekziston, s'e mbishkruaj."
else sed "s|__DOMAIN__|$KUDALIM_DOMAIN|g" nginx-kudalim.conf > "$SITE"; ln -sf "$SITE" /etc/nginx/sites-enabled/kudalim; fi
if nginx -t 2>/dev/null; then systemctl reload nginx; else echo "Gabim në nginx: e heq."; rm -f /etc/nginx/sites-enabled/kudalim; nginx -t; exit 1; fi

echo "==> 5/5 HTTPS dhe kopja e natës"
CB="certbot --nginx --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --redirect -q"
# me www nëse DNS-i i www tregon këtu; përndryshe vetëm domeni kryesor
$CB -d "$KUDALIM_DOMAIN" -d "www.$KUDALIM_DOMAIN" 2>/dev/null || $CB -d "$KUDALIM_DOMAIN" \
  || echo "KUJDES: certifikata HTTPS nuk u mor (kontrolloni që DNS-i tregon te ky server)."
nginx -t 2>/dev/null && systemctl reload nginx
install -m 755 backup.sh /usr/local/bin/kudalim-backup
echo "27 3 * * * root /usr/local/bin/kudalim-backup >> /var/log/kudalim-backup.log 2>&1" > /etc/cron.d/kudalim-backup
echo "Gati: https://$KUDALIM_DOMAIN"
