#!/usr/bin/env bash
# =============================================================================
# fb-staging.sh — Fatanpur Bazaar ka STAGING (naya code pehle yahan, phir live)
#
#   https://staging.fatanpurbazaar.com       website (password: dashboard wala, user admin)
#   https://staging-api.fatanpurbazaar.com   API (app/website isi se baat karte hain)
#
#   bash fb-staging.sh setup          → pehli baar: stack + live data ki copy + build + SSL
#   bash fb-staging.sh deploy         → sirf build + deploy + SSL (setup beech me ruka ho to)
#   bash fb-staging.sh refresh-data   → staging DB ko live ki taaza copy se badlo
#   Naya code:  vps-build fbstaging <branch>  →  vps-deploy fbstaging <tag>
#
# Live (fatanpurbazaar) ko sirf PADHTA hai: backup + photos copy. Uske containers/DB/config nahi chhoota.
# Staging ke secrets (JWT/APP/EDGE/DB) bilkul alag — live ka login token staging par nahi chalta.
# =============================================================================
set -euo pipefail
umask 022   # ⚠️ 077 se git clone ki files sirf root padh sake → image me node user "permission denied"
ROOT=/srv; LIVE=$ROOT/fatanpurbazaar; S=$ROOT/fbstaging
WEB_HOST=staging.fatanpurbazaar.com; API_HOST=staging-api.fatanpurbazaar.com
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"
[[ -f $LIVE/compose.yaml && -f $LIVE/app.env ]] || die "live stack $LIVE nahi mila"
rnd() { openssl rand -hex 32; }
lget() { grep -E "^$2=" "$1" | tail -1 | cut -d= -f2-; }

check_dns() {
  local ip h a; ip=$(hostname -I | awk '{print $1}')
  for h in $WEB_HOST $API_HOST; do
    a=$(dig +short A "$h" @1.1.1.1 | tail -1)
    [[ $a == "$ip" ]] && echo "   ✅ $h → $a" || die "$h abhi VPS ($ip) par nahi (mila: ${a:-kuch nahi}). hPanel DNS me A record jodiye, 5 min ruk kar dobara."
  done
}

patch_build() { # vps-build: NEXT_PUBLIC_* URLs project .env se (staging ka website staging-api se baat kare)
  local B=$ROOT/_infra/bin/vps-build
  if ! grep -q '^umask 022' "$B"; then   # kisi bhi shell umask se image me galat permission na aaye
    sed -i '0,/^BIN=/s//umask 022\nBIN=/' "$B" && bash -n "$B" && say "   vps-build: umask 022"
  fi
  grep -q 'NEXT_PUBLIC_API_URL' "$B" && return 0
  cp -p "$B" "$B.bak-$(date +%Y%m%d%H%M%S)"
  python3 - "$B" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read()
old='''docker build -f "$DF/web.Dockerfile" --build-arg GIT_COMMIT="$SHA" \\
  --build-arg NEXT_PUBLIC_VAPID_PUBLIC_KEY="$(env_get "$PDIR" NEXT_PUBLIC_VAPID_PUBLIC_KEY || true)" \\
  -t "$WEB_IMAGE:$TAG" "$SRC"'''
new='''# NEXT_PUBLIC_* build ke waqt bundle me jaate hain — .env me ho tabhi do (warna Dockerfile ka live default)
WARGS=(--build-arg GIT_COMMIT="$SHA")
for k in NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_API_URL NEXT_PUBLIC_SOCKET_URL NEXT_PUBLIC_VAPID_PUBLIC_KEY; do
  v=$(env_get "$PDIR" "$k" || true); if [[ -n $v ]]; then WARGS+=(--build-arg "$k=$v"); fi
done
docker build -f "$DF/web.Dockerfile" "${WARGS[@]}" -t "$WEB_IMAGE:$TAG" "$SRC"'''
assert old in s, "vps-build badla hua hai — patch nahi laga"
open(p,'w').write(s.replace(old,new))
PY
  bash -n "$B" || die "vps-build patch galat"
  say "   vps-build: ab har project ke apne website URLs (live par koi farak nahi — uske .env me ye keys nahi)"
}

make_stack() {
  [[ -f $S/compose.yaml ]] && { say "   $S pehle se hai"; return 0; }
  install -d -m 755 "$S" "$S/backups/db" "$S/backups/media" "$S/docker"
  cp -a "$LIVE/mariadb" "$S/mariadb"
  sed 's/^name: fatanpurbazaar$/name: fbstaging/' "$LIVE/compose.yaml" >"$S/compose.yaml"
  grep -q '^name: fbstaging$' "$S/compose.yaml" || die "compose name nahi badla"
  cp -a "$LIVE/docker/." "$S/docker/" 2>/dev/null || true
  # .env — live jaisa, par alag ports/passwords/images/URLs
  grep -vE '^(DB_PASSWORD|DB_ROOT_PASSWORD|WEB_PORT|API_PORT|IMAGE_TAG|API_IMAGE|WEB_IMAGE|NEXT_PUBLIC_[A-Z_]+)=' "$LIVE/.env" \
    | sed 's/^# fatanpurbazaar/# fbstaging (STAGING)/' >"$S/.env"
  cat >>"$S/.env" <<EOF
DB_PASSWORD=$(openssl rand -hex 20)
DB_ROOT_PASSWORD=$(openssl rand -hex 20)
WEB_PORT=3111
API_PORT=3112
IMAGE_TAG=
API_IMAGE=fatanpur-api-staging
WEB_IMAGE=fatanpur-web-staging
NEXT_PUBLIC_SITE_URL=https://$WEB_HOST
NEXT_PUBLIC_API_URL=https://$API_HOST
NEXT_PUBLIC_SOCKET_URL=https://$API_HOST
EOF
  # app.env — live wala, par naye secrets + staging URLs; Play-review bypass staging me nahi
  grep -vE '^(APP_URL|API_URL|ALLOWED_ORIGINS|JWT_SECRET|JWT_REFRESH_SECRET|APP_SECRET|EDGE_SECRET|PLAY_REVIEW_[A-Z_]+|COOKIE_DOMAIN)=' "$LIVE/app.env" \
    | sed 's/^# .*/# fbstaging — live app.env se, secrets + URLs alag (fb-staging.sh)/' >"$S/app.env"
  local edge; edge=$(rnd)
  cat >>"$S/app.env" <<EOF
APP_URL='https://$WEB_HOST'
API_URL='https://$API_HOST'
ALLOWED_ORIGINS='https://$WEB_HOST'
JWT_SECRET='$(rnd)'
JWT_REFRESH_SECRET='$(rnd)'
APP_SECRET='$(rnd)'
EDGE_SECRET='$edge'
EOF
  { grep -vE '^(EDGE_SECRET|COOKIE_DOMAIN)=' "$LIVE/web.env" | sed 's/^# .*/# fbstaging web.env/'; echo "EDGE_SECRET='$edge'"; } >"$S/web.env"
  chmod 600 "$S/.env" "$S/app.env" "$S/web.env"   # secrets: sirf root
  install -d -o 1000 -g 1000 "$S/storage"
  say "   stack bana: $S (ports 3111/3112, alag secrets)"
}

copy_data() {
  say "   live DB ka taaza backup (sirf padhna)"
  local F; F=$("$ROOT/_infra/bin/vps-backup" fatanpurbazaar | tail -1)
  [[ -s $F ]] || die "live backup nahi bana"
  (cd "$S" && docker compose up -d db >/dev/null)
  for _ in $(seq 1 60); do (cd "$S" && docker compose ps db --format '{{.Health}}' 2>/dev/null) | grep -x healthy >/dev/null && break; sleep 2; done
  (cd "$S" && docker compose ps db --format '{{.Health}}') | grep -x healthy >/dev/null || die "staging DB healthy nahi hua"
  (cd "$S" && docker compose --profile app stop api worker web >/dev/null 2>&1 || true)
  (cd "$S" && docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -e "DROP DATABASE IF EXISTS \`$MARIADB_DATABASE\`; CREATE DATABASE \`$MARIADB_DATABASE\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"')
  zcat "$F" | (cd "$S" && docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot')
  local n; n=$(cd "$S" && docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=\"$MARIADB_DATABASE\""')
  (( n > 20 )) || die "staging import adhoora ($n tables)"
  say "   staging DB: $n tables (live ki copy, $(basename "$F"))"
  rsync -a --delete --exclude 'backups/' --exclude 'logs/' "$LIVE/storage/" "$S/storage/"
  chown -R 1000:1000 "$S/storage"
  say "   photos copy: $(find "$S/storage/uploads" -type f 2>/dev/null | wc -l) files"
}

nginx_https() {
  local bk; bk=/root/nginx-backup-$(date +%Y%m%d-%H%M%S).tgz; tar czf "$bk" -C /etc nginx
  restore() { rm -rf /etc/nginx; tar xzf "$bk" -C /etc; nginx -t && systemctl reload nginx; die "$1 — nginx purani config wapas"; }
  cat >/etc/nginx/sites-available/fbstaging <<EOF
server {
    listen 80; listen [::]:80;
    server_name $WEB_HOST $API_HOST;
    location ^~ /.well-known/acme-challenge/ { root /var/www/acme; default_type text/plain; }
    location / { return 301 https://\$host\$request_uri; }
}
EOF
  ln -sfn /etc/nginx/sites-available/fbstaging /etc/nginx/sites-enabled/fbstaging
  nginx -t 2>/dev/null && systemctl reload nginx || restore "HTTP config galat"
  sleep 2
  certbot certonly --webroot -w /var/www/acme --cert-name fbstaging -d $WEB_HOST -d $API_HOST \
    --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx" \
    || restore "certificate nahi mila"
  sed 's#/etc/letsencrypt/live/fatanpurbazaar.com/#/etc/letsencrypt/live/fbstaging/#; s/shared:FBSSL:10m/shared:STGSSL:2m/' \
    /etc/nginx/snippets/fatanpurbazaar-tls.conf >/etc/nginx/snippets/fbstaging-tls.conf
  [[ -s /etc/nginx/monitor.htpasswd ]] || die "/etc/nginx/monitor.htpasswd nahi (pehle vps-monitor.sh install)"
  cat >>/etc/nginx/sites-available/fbstaging <<EOF
# STAGING website — password (dashboard wala) + search engine se chhupa
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $WEB_HOST;
    include /etc/nginx/snippets/fbstaging-tls.conf;
    include /etc/nginx/snippets/fatanpurbazaar-gzip.conf;
    client_max_body_size 2m;
    add_header X-Robots-Tag "noindex, nofollow" always;
    auth_basic "Fatanpur STAGING";
    auth_basic_user_file /etc/nginx/monitor.htpasswd;
    location = /robots.txt { auth_basic off; default_type text/plain; return 200 "User-agent: *\nDisallow: /\n"; }
    location / { proxy_pass http://127.0.0.1:3111; include /etc/nginx/snippets/fatanpurbazaar-proxy.conf; }
}
# STAGING API — browser CORS ki wajah se password nahi; API khud login maangta hai. Search engine se chhupa.
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $API_HOST;
    include /etc/nginx/snippets/fbstaging-tls.conf;
    include /etc/nginx/snippets/fatanpurbazaar-gzip.conf;
    client_max_body_size 10m;
    add_header X-Robots-Tag "noindex, nofollow" always;
    location /socket {
        proxy_pass http://127.0.0.1:3112; include /etc/nginx/snippets/fatanpurbazaar-proxy.conf;
        proxy_buffering off; proxy_read_timeout 3600s; proxy_send_timeout 3600s;
    }
    location / { proxy_pass http://127.0.0.1:3112; include /etc/nginx/snippets/fatanpurbazaar-proxy.conf; }
}
EOF
  nginx -t 2>/dev/null && systemctl reload nginx || restore "HTTPS config galat"
  sleep 2
}

tests() {
  say "test"
  local c
  c=$(curl -s -o /dev/null -m15 -w '%{http_code}' https://$WEB_HOST/ || true);  echo "   $([[ $c == 401 ]] && echo ✅ || echo ❌) staging website bina password → $c (401 chahiye)"
  c=$(curl -s -m15 https://$API_HOST/v1/health || true); echo "   $([[ $c == *'"db":"up"'* ]] && echo ✅ || echo ❌) staging API health → ${c:0:60}"
  c=$(curl -s -o /dev/null -m15 -w '%{http_code}' https://fatanpurbazaar.com/ || true); echo "   $([[ $c == 200 ]] && echo ✅ || echo ❌) LIVE website abhi bhi → $c"
  c=$(curl -s -m15 https://api.fatanpurbazaar.com/v1/health || true); echo "   $([[ $c == *'"db":"up"'* ]] && echo ✅ || echo ❌) LIVE API abhi bhi → ${c:0:40}"
}

build_deploy() {
  say "5/6 build + deploy (main branch, 2–4 min)"
  local out tag
  out=$("$ROOT/_infra/bin/vps-build" fbstaging main | tee /dev/stderr) || die "build fail"
  tag=$(grep -oE 'sha-[0-9a-f]{7}' <<<"$out" | tail -1); [[ -n $tag ]] || die "tag nahi mila"
  "$ROOT/_infra/bin/vps-deploy" fbstaging "$tag" || die "deploy fail"
  say "6/6 Nginx + SSL"; nginx_https
  tests
  say "HO GAYA → https://$WEB_HOST (user admin, dashboard wala password)"
}

case "${1:-}" in
  setup)
    say "1/6 DNS";            check_dns
    say "2/6 vps-build";      patch_build
    say "3/6 staging stack";  make_stack
    say "4/6 live data copy"; copy_data
    build_deploy
    ;;
  deploy)
    [[ -f $S/compose.yaml ]] || die "pehle: setup"
    patch_build
    build_deploy
    ;;
  refresh-data)
    [[ -f $S/compose.yaml ]] || die "pehle: setup"
    copy_data
    (cd "$S" && docker compose --profile app up -d)
    say "staging ka data live ki taaza copy se badal gaya"
    ;;
  *) echo "use: bash $0 setup | deploy | refresh-data"; exit 1 ;;
esac
