#!/usr/bin/env bash
# Set up self-hosted Supabase on a fresh Ubuntu 24.04 VPS.
#
# Run as root:
#   bash setup-vps.sh supabase.shegagebeya.com https://shegagebeya.com
#
# Before you run it, point a DNS "A" record for the first argument at the
# server IP. Caddy needs that record to get a free HTTPS certificate.
#
# This script installs: Docker, Caddy, a 2 GB swap file, a firewall, and the
# official Supabase stack (self-hosted/v0.8.6) in /opt/sq/project.

set -euo pipefail

DOMAIN="${1:-}"
APP_URL="${2:-}"
if [ -z "$DOMAIN" ] || [ -z "$APP_URL" ]; then
  echo "Usage: bash setup-vps.sh <supabase-domain> <app-url>" >&2
  echo "Example: bash setup-vps.sh supabase.shegagebeya.com https://shegagebeya.com" >&2
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Run this as root." >&2
  exit 1
fi

echo "==> 1/8 Base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl jq openssl ufw ca-certificates debian-keyring debian-archive-keyring apt-transport-https

echo "==> 2/8 Swap (2 GB)"
if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> 3/8 Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "==> 4/8 Supabase source (self-hosted/v0.8.6)"
mkdir -p /opt/sq
cd /opt/sq
if [ ! -d /opt/sq/project ]; then
  rm -rf /opt/sq/supabase
  git clone --filter=blob:none --no-checkout --depth=1 --quiet \
    --branch self-hosted/v0.8.6 https://github.com/supabase/supabase
  cd /opt/sq/supabase
  git sparse-checkout init --cone
  git sparse-checkout set docker
  git checkout --quiet
  mkdir -p /opt/sq/project
  cp -rf /opt/sq/supabase/docker/. /opt/sq/project/
  printf ' ref=self-hosted/v0.8.6\n' > /opt/sq/project/.supabase-version
fi
cd /opt/sq/project
[ -f .env ] || cp .env.example .env

echo "==> 5/8 Secrets and URLs"
grep -q '^POSTGRES_PASSWORD=.\+' .env || sh utils/generate-keys.sh --update-env
grep -q '^SUPABASE_PUBLISHABLE_KEY=.\+' .env || sh utils/add-new-auth-keys.sh --update-env

set_kv() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    echo "${key}=${value}" >> .env
  fi
}
set_kv SUPABASE_PUBLIC_URL "https://${DOMAIN}"
set_kv API_EXTERNAL_URL "https://${DOMAIN}"
set_kv SITE_URL "${APP_URL}"
set_kv PROXY_DOMAIN "${DOMAIN}"

echo "==> 6/8 Caddy (HTTPS in front of the API gateway)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi
cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
  encode zstd gzip
  reverse_proxy 127.0.0.1:8000
}
EOF
systemctl restart caddy

echo "==> 7/8 Firewall"
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "==> 8/8 Start Supabase"
docker compose pull -q
sh run.sh start
docker compose ps

echo
echo "Done. Open https://${DOMAIN} for the dashboard."
echo "Show the keys with: cd /opt/sq/project && sh run.sh secrets"
echo "Point the app at it with VITE_SUPABASE_URL=https://${DOMAIN}"
echo "Keep the current Supabase project online until the new one is tested."
