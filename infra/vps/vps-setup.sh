#!/usr/bin/env bash
# =============================================================================
# VPS multi-project layout — Fatanpur Bazaar · Shrigwal · Badshahpur Bazaar
#
# Har project ka apna isolated Docker Compose stack:
#   /srv/<project>/compose.yaml   apna network, apne volumes, apne secrets (.env 600)
#   /srv/<project>/backups/       apna DB + media backup
#   /srv/<project>/releases.log   deploy history (rollback isi se)
# Shared (infra) sirf: /srv/_infra/bin (backup/restore/deploy/rollback/status),
# systemd backup timer, host Nginx.
#
# Idempotent: dobara chalao to maujooda .env / compose / data ko CHHOOTA NAHI.
# Chalao:  bash vps-setup.sh            (root)
# =============================================================================
set -euo pipefail

ROOT="${VPS_ROOT:-/srv}"
SYSTEMD_DIR="${VPS_SYSTEMD_DIR:-/etc/systemd/system}"
PROJECTS=(fatanpurbazaar shrigwal badshahpurbazaar)
declare -A DOMAIN=([fatanpurbazaar]=fatanpurbazaar.com [shrigwal]=shrigwal.com [badshahpurbazaar]=badshahpurbazaar.com)
# Har project ka apna port block (sirf 127.0.0.1 par — bahar sirf Nginx 80/443)
declare -A PORTBASE=([fatanpurbazaar]=3100 [shrigwal]=3200 [badshahpurbazaar]=3300)

log() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
skip() { printf '    (pehle se hai, chhoda) %s\n' "$*"; }

[[ $EUID -eq 0 || -n "${VPS_ROOT:-}" ]] || { echo "root se chalao"; exit 1; }

secret() { openssl rand -hex "$(( ${1:-40} / 2 ))"; }

write_if_absent() { # path mode  (content stdin)
  local path=$1 mode=$2
  if [[ -e $path ]]; then skip "$path"; cat >/dev/null; return; fi
  install -m "$mode" /dev/null "$path"
  cat >"$path"
  log "bana: $path"
}

# --------------------------------------------------------------------------- infra
install -d -m 755 "$ROOT/_infra/bin"

cat >"$ROOT/_infra/bin/vps-lib.sh" <<'LIB'
# Shared helpers — har infra script source karta hai.
set -euo pipefail
ROOT="${VPS_ROOT:-/srv}"
die() { echo "❌ $*" >&2; exit 1; }
say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
project_dir() {
  local p=${1:-}; [[ -n $p ]] || die "project naam do (jaise: fatanpurbazaar)"
  [[ $p =~ ^[a-z0-9-]+$ ]] || die "galat project naam: $p"
  [[ -f $ROOT/$p/compose.yaml ]] || die "$ROOT/$p/compose.yaml nahi mila"
  echo "$ROOT/$p"
}
env_get() { grep -E "^$2=" "$1/.env" | tail -1 | cut -d= -f2-; }
env_set() { # dir key value
  if grep -qE "^$2=" "$1/.env"; then sed -i "s|^$2=.*|$2=$3|" "$1/.env"; else echo "$2=$3" >>"$1/.env"; fi
}
dc() { (cd "$PDIR" && docker compose "$@"); }
# C143 — the shared road-routing network must exist before `up` (the API joins it); georoute itself may be off.
geonet() { docker network inspect georoute >/dev/null 2>&1 || docker network create --internal georoute >/dev/null; }
lock() { exec 9>"$PDIR/.ops.lock"; flock -n 9 || die "is project par dusra deploy/backup chal raha hai"; }
LIB

cat >"$ROOT/_infra/bin/vps-backup" <<'SH'
#!/usr/bin/env bash
# vps-backup <project> [--media]   — DB dump (+ media tar). Retention: DB 14 din, media 7 din.
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
PDIR=$(project_dir "${1:-}"); P=$1; lock
TS=$(date +%Y%m%d-%H%M%S); install -d -m 700 "$PDIR/backups/db" "$PDIR/backups/media"
OUT="$PDIR/backups/db/$P-$TS.sql.gz"
dc ps --status running --services | grep -x db >/dev/null || die "$P ka db container chal nahi raha"
# Password host ke process list me kabhi nahi aata — container ke andar ke env se padha jaata hai.
dc exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb-dump -uroot \
  --single-transaction --quick --routines --triggers --events --hex-blob \
  --databases "$MARIADB_DATABASE"' | gzip -6 >"$OUT.part"
gzip -t "$OUT.part" || die "backup kharab bana"
SIZE=$(stat -c %s "$OUT.part"); (( SIZE > 512 )) || die "backup sirf $SIZE bytes — gadbad"
mv "$OUT.part" "$OUT"; chmod 600 "$OUT"
say "DB backup: $OUT ($(numfmt --to=iec "$SIZE"))"
if [[ ${2:-} == --media && -d $PDIR/storage ]]; then
  M="$PDIR/backups/media/$P-media-$TS.tar.gz"
  tar -czf "$M" -C "$PDIR" --exclude=storage/backups --exclude=storage/logs storage && chmod 600 "$M" && say "Media backup: $M ($(du -h "$M" | cut -f1))"
fi
find "$PDIR/backups/db" -name '*.sql.gz' -mtime +14 -delete
find "$PDIR/backups/media" -name '*.tar.gz' -mtime +7 -delete
echo "$OUT"
SH

cat >"$ROOT/_infra/bin/vps-restore" <<'SH'
#!/usr/bin/env bash
# vps-restore <project> <backup.sql.gz>  — pehle naya backup leta hai, phir restore. Confirm maangta hai.
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
PDIR=$(project_dir "${1:-}"); P=$1; FILE=${2:-}
[[ -f $FILE ]] || die "backup file do: vps-restore $P $PDIR/backups/db/<file>.sql.gz"
gzip -t "$FILE" || die "file kharab hai"
echo "⚠️  $P ka database is file se BADAL jayega: $FILE"
read -r -p "Pakka? 'RESTORE $P' likho: " ans; [[ $ans == "RESTORE $P" ]] || die "ruk gaya"
"$BIN/vps-backup" "$P" >/dev/null && say "restore se pehle ka backup le liya"
lock
gunzip -c "$FILE" | dc exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot'
say "restore ho gaya: $FILE"
SH

cat >"$ROOT/_infra/bin/vps-deploy" <<'SH'
#!/usr/bin/env bash
# vps-deploy <project> <image-tag>
#   1. DB backup  2. naye images pull  3. migration  4. up  5. health check
#   Health fail → apne aap purane tag par wapas (DB nahi chhoota — migrations additive hoti hain).
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
PDIR=$(project_dir "${1:-}"); P=$1; TAG=${2:-}
[[ $TAG =~ ^[A-Za-z0-9._-]+$ ]] || die "image tag do: vps-deploy $P <tag>"
PREV=$(env_get "$PDIR" IMAGE_TAG || true)
BK=$("$BIN/vps-backup" "$P" | tail -1)
lock
env_set "$PDIR" IMAGE_TAG "$TAG"
rollback_now() {
  echo "❌ $1 — purane tag '$PREV' par wapas ja raha hoon" >&2
  env_set "$PDIR" IMAGE_TAG "$PREV"
  if [[ -n $PREV ]]; then geonet; dc --profile app up -d --remove-orphans; else dc --profile app stop api worker web || true; fi
  echo "$(date -Is) ROLLBACK $TAG -> $PREV ($1)" >>"$PDIR/releases.log"
  exit 1
}
API_IMG="$(env_get "$PDIR" API_IMAGE):$TAG"
if ! docker image inspect "$API_IMG" >/dev/null 2>&1; then
  dc --profile app pull || rollback_now "image $TAG na local hai na registry me — pehle: vps-build $P"
fi
MIG=$(env_get "$PDIR" MIGRATE_CMD || true)
if [[ -n $MIG ]]; then
  # shellcheck disable=SC2086  # MIGRATE_CMD jaan-boojhkar shabdon me tootna chahiye
  dc --profile app run --rm --no-deps api $MIG || rollback_now "migration fail (backup: $BK)"
fi
geonet; dc --profile app up -d --remove-orphans
URL="http://127.0.0.1:$(env_get "$PDIR" API_PORT)$(env_get "$PDIR" HEALTH_PATH)"
for _ in $(seq 1 30); do curl -fsS -o /dev/null "$URL" && break; sleep 2; done
curl -fsS -o /dev/null "$URL" || rollback_now "health check fail ($URL)"
echo "$(date -Is) DEPLOY $PREV -> $TAG (backup: $BK)" >>"$PDIR/releases.log"
say "$P par $TAG chalu. Wapas jaana ho to: vps-rollback $P"
SH

cat >"$ROOT/_infra/bin/vps-rollback" <<'SH'
#!/usr/bin/env bash
# vps-rollback <project> [tag]  — default: pichhla successful tag (releases.log se)
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
PDIR=$(project_dir "${1:-}"); P=$1; TAG=${2:-}
if [[ -z $TAG ]]; then
  TAG=$(grep ' DEPLOY ' "$PDIR/releases.log" 2>/dev/null | tail -1 | awk '{print $3}')
fi
[[ -n $TAG ]] || die "koi pichhla tag nahi mila — tag khud do"
lock; CUR=$(env_get "$PDIR" IMAGE_TAG || true)
env_set "$PDIR" IMAGE_TAG "$TAG"
geonet; dc --profile app up -d --remove-orphans
echo "$(date -Is) ROLLBACK $CUR -> $TAG (manual)" >>"$PDIR/releases.log"
say "$P wapas $TAG par. DB bhi purana chahiye to: vps-restore $P <backup>"
SH

cat >"$ROOT/_infra/bin/vps-build" <<'SH'
#!/usr/bin/env bash
# vps-build <project> [branch|commit]   (default: main)
#   GitHub se code laata hai → API + web images banata hai (ek ke baad ek, kabhi saath nahi).
#   Tag = sha-<commit 7 akshar>.  Phir:  vps-deploy <project> <tag>
umask 022
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
PDIR=$(project_dir "${1:-}"); P=$1; REF=${2:-main}
REPO=$(env_get "$PDIR" GIT_REPO || true); [[ -n $REPO ]] || die ".env me GIT_REPO nahi"
API_IMAGE=$(env_get "$PDIR" API_IMAGE); WEB_IMAGE=$(env_get "$PDIR" WEB_IMAGE)
lock
SRC=$PDIR/src
[[ -d $SRC/.git ]] || { say "pehli baar clone: $REPO"; git clone --quiet "$REPO" "$SRC"; }
git -C "$SRC" fetch --quiet --prune --force origin '+refs/heads/*:refs/remotes/origin/*'
SHA=$(git -C "$SRC" rev-parse --verify --quiet "origin/$REF^{commit}" || git -C "$SRC" rev-parse --verify --quiet "$REF^{commit}") \
  || die "branch/commit '$REF' nahi mila"
git -C "$SRC" -c advice.detachedHead=false checkout --quiet --force "$SHA"
git -C "$SRC" clean -fdxq
TAG="sha-${SHA:0:7}"
MSG=$(git -C "$SRC" log -1 --format='%ci  %s' "$SHA")
DF="$SRC/infra/docker"; [[ -f $DF/api.Dockerfile ]] || DF="$PDIR/docker"
[[ -f $SRC/.dockerignore ]] || cp "$PDIR/docker/.dockerignore" "$SRC/.dockerignore"
say "commit: $TAG  ($MSG)"
say "1/2 API image banana shuru…"
docker build --pull -f "$DF/api.Dockerfile" --build-arg GIT_COMMIT="$SHA" -t "$API_IMAGE:$TAG" "$SRC"
say "2/2 Website image banana shuru…"
# NEXT_PUBLIC_* build ke waqt bundle me jaate hain — .env me ho tabhi do (warna Dockerfile ka live default)
WARGS=(--build-arg GIT_COMMIT="$SHA")
for k in NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_API_URL NEXT_PUBLIC_SOCKET_URL NEXT_PUBLIC_VAPID_PUBLIC_KEY; do
  v=$(env_get "$PDIR" "$k" || true); if [[ -n $v ]]; then WARGS+=(--build-arg "$k=$v"); fi
done
docker build -f "$DF/web.Dockerfile" "${WARGS[@]}" -t "$WEB_IMAGE:$TAG" "$SRC"
echo "$(date -Is) BUILD $TAG ($REF: $MSG)" >>"$PDIR/releases.log"
# Purane images: aakhri 5 rakho (abhi wala + pichhla kabhi nahi hatega)
CUR=$(env_get "$PDIR" IMAGE_TAG || true)
for img in "$API_IMAGE" "$WEB_IMAGE"; do
  docker images "$img" --format '{{.Tag}}' | grep '^sha-' | tail -n +6 | while read -r t; do
    [[ $t == "$CUR" || $t == "$TAG" ]] || docker rmi "$img:$t" >/dev/null 2>&1 || true
  done
done
say "Images taiyar: $TAG"
echo "   Ab chalao:  vps-deploy $P $TAG"
SH

cat >"$ROOT/_infra/bin/vps-status" <<'SH'
#!/usr/bin/env bash
# vps-status — har project ke containers, RAM/CPU, disk
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
echo "=== HOST ==="; free -h | sed -n '1,3p'; df -h / | tail -1
echo; echo "=== CONTAINERS ==="
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
echo; echo "=== PROJECT DISK ==="
for d in "$ROOT"/*/compose.yaml; do
  p=$(basename "$(dirname "$d")")
  vol=$(docker system df -v --format '{{range .Volumes}}{{.Name}} {{.Size}}{{"\n"}}{{end}}' 2>/dev/null | awk -v p="$p" '$1 ~ "^"p"_" {print $2}' | paste -sd+)
  printf '%-20s files %-8s volumes %s\n' "$p" "$(du -sh "$(dirname "$d")" 2>/dev/null | cut -f1)" "${vol:--}"
done
SH

cat >"$ROOT/_infra/bin/vps-backup-all" <<'SH'
#!/usr/bin/env bash
# Systemd timer ise roz chalata hai. Ek project fail ho to baaki rukte nahi.
BIN=$(dirname "$(readlink -f "$0")"); source "$BIN/vps-lib.sh"
rc=0
for d in "$ROOT"/*/compose.yaml; do
  p=$(basename "$(dirname "$d")")
  ( cd "$(dirname "$d")" && docker compose ps --status running --services 2>/dev/null | grep -x db >/dev/null ) || { echo "skip $p (db band)"; continue; }
  "$BIN/vps-backup" "$p" --media || { echo "❌ backup fail: $p"; rc=1; }
done
exit $rc
SH

chmod 755 "$ROOT"/_infra/bin/vps-*
chmod 644 "$ROOT/_infra/bin/vps-lib.sh"
for f in "$ROOT"/_infra/bin/vps-*; do [[ $f == *.sh ]] || ln -sf "$f" "/usr/local/bin/$(basename "$f")" 2>/dev/null || true; done
log "infra scripts: $ROOT/_infra/bin (vps-build, vps-deploy, vps-rollback, vps-backup, vps-restore, vps-status)"

# --------------------------------------------------------------------------- projects
mariadb_cnf() {
cat <<'CNF'
[mysqld]
character-set-server  = utf8mb4
collation-server      = utf8mb4_unicode_ci
default-time-zone     = '+05:30'
skip-name-resolve
max_connections       = 80
innodb_buffer_pool_size = 256M
innodb_flush_log_at_trx_commit = 1
slow_query_log        = 1
long_query_time       = 1
CNF
}

db_service() {
cat <<'YML'
  db:
    image: mariadb:10.11
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: ${DB_NAME}
      MARIADB_USER: ${DB_USER}
      MARIADB_PASSWORD: ${DB_PASSWORD}
      MARIADB_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}
      TZ: Asia/Kolkata
    volumes:
      - db-data:/var/lib/mysql
      - ./mariadb/conf.d:/etc/mysql/conf.d:ro
    networks: [backend]
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 30s
YML
}

fatanpur_compose() {
cat <<'YML'
# fb-compose v2 — Fatanpur Bazaar isolated stack. Website + Android app dono isi API + DB ko use karte hain.
#   web  → https://fatanpurbazaar.com      (host Nginx → 127.0.0.1:${WEB_PORT})
#   api  → https://api.fatanpurbazaar.com  (host Nginx → 127.0.0.1:${API_PORT}, Socket.IO bhi)
# App services `app` profile me hain: `docker compose up -d` sirf db chalata hai;
# app `vps-deploy fatanpurbazaar <tag>` se aata hai (backup + migration + health + auto-rollback).
name: fatanpurbazaar

services:
YML
db_service
cat <<'YML'

  api:
    image: ${API_IMAGE}:${IMAGE_TAG:-none}
    profiles: [app]
    restart: unless-stopped
    env_file: [./app.env]
    environment:
      DB_HOST: db
      DB_PORT: "3306"
      DB_NAME: ${DB_NAME}
      DB_USER: ${DB_USER}
      DB_PASSWORD: ${DB_PASSWORD}
      STORAGE_PATH: /app/storage
      TZ: Asia/Kolkata
    volumes:
      - ./storage:/app/storage
    ports: ["127.0.0.1:${API_PORT}:${API_INTERNAL_PORT}"]
    depends_on:
      db: { condition: service_healthy }
    networks: [backend, edge, georoute]

  worker:
    image: ${API_IMAGE}:${IMAGE_TAG:-none}
    profiles: [app]
    restart: unless-stopped
    # Har 5 min: cron tick (queue drain, auto-cancel, backups-in-app, rollups). Fail ho to bhi loop chalta rahe.
    command: ["sh", "-c", "while :; do node dist/cli.js cron || echo cron-tick-failed; sleep 300; done"]
    healthcheck: { disable: true }
    env_file: [./app.env]
    environment:
      DB_HOST: db
      DB_PORT: "3306"
      DB_NAME: ${DB_NAME}
      DB_USER: ${DB_USER}
      DB_PASSWORD: ${DB_PASSWORD}
      STORAGE_PATH: /app/storage
      TZ: Asia/Kolkata
    volumes:
      - ./storage:/app/storage
    depends_on:
      db: { condition: service_healthy }
    networks: [backend, edge]

  web:
    image: ${WEB_IMAGE}:${IMAGE_TAG:-none}
    profiles: [app]
    restart: unless-stopped
    env_file: [./web.env]
    environment:
      TZ: Asia/Kolkata
      API_INTERNAL_URL: http://api:3000   # server→API isi private network se, internet hop nahi
    ports: ["127.0.0.1:${WEB_PORT}:${WEB_INTERNAL_PORT}"]
    depends_on:
      api: { condition: service_healthy }
    networks: [edge]

networks:
  backend: { internal: true }   # DB tak sirf isi project ke containers; internet bhi nahi
  edge: {}
  georoute: { external: true }  # C143 — shared road routing (infra/shared/georoute), http://georoute:8002

volumes:
  db-data: {}
YML
}

generic_compose() { # project domain
cat <<YML
# $1 — isolated stack (${2}). Abhi sirf DB; app ka stack tay hone par web/api yahin judenge.
name: $1

services:
YML
db_service
cat <<'YML'

networks:
  backend: { internal: true }

volumes:
  db-data: {}
YML
}

project_env() { # project
local p=$1 base=${PORTBASE[$1]}
cat <<ENV
# $p — secrets. chmod 600. Git me KABHI nahi.
DB_NAME=${p//-/_}
DB_USER=${p//-/_}_app
DB_PASSWORD=$(secret 40)
DB_ROOT_PASSWORD=$(secret 40)
WEB_PORT=$((base + 1))
API_PORT=$((base + 2))
IMAGE_TAG=
ENV
if [[ $p == fatanpurbazaar ]]; then cat <<'ENV'
API_IMAGE=fatanpur-api
WEB_IMAGE=fatanpur-web
GIT_REPO=https://github.com/ashish20013/Fatanpur_Bazaar.git
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
API_INTERNAL_PORT=3000
WEB_INTERNAL_PORT=3000
HEALTH_PATH=/v1/health
MIGRATE_CMD=node dist/cli.js migrate
ENV
fi
}

fatanpur_dockerfiles() { # dir — hamesha naye likho (ye infra hai, data nahi)
install -d -m 755 "$1"
cat >"$1/api.Dockerfile" <<'FBDOCKER'
# syntax=docker/dockerfile:1.7
# Fatanpur Bazaar API (NestJS) — production image.
# Build context: repo root.  docker build -f infra/docker/api.Dockerfile .
# Same image runs 3 roles: api (default CMD), migrate (deploy step), worker (cron loop).

ARG NODE_IMAGE=node:24-bookworm-slim

# ── 1. build: full deps + tsc ───────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages packages
COPY scripts scripts
COPY apps/api apps/api
RUN npm run check:no-spread && npm run build:api

# ── 2. prod-deps: sirf runtime packages (no .npmrc → include=dev lagu nahi hota) ──
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --workspace=apps/api --no-audit --no-fund \
 && rm -rf apps/web packages/config

# ── 3. runtime ──────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runtime
# tzdata: Date() ko Asia/Kolkata chahiye (env.ts TZ literal check karta hai)
# mariadb-client: app ka apna `backup:db` cron task mysqldump chalata hai (10.11 = server jaisa)
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends tzdata mariadb-client \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    HOST=0.0.0.0 \
    PORT=3000 \
    NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json
COPY --from=build /repo/packages/shared-types/package.json ./packages/shared-types/package.json
COPY --from=build /repo/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
COPY --from=build /repo/apps/api/dist ./apps/api/dist
# Storage volume yahan mount hota hai; code read-only rehta hai (root ka), process `node` user.
RUN mkdir -p /app/storage && chown node:node /app/storage
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
FBDOCKER
cat >"$1/web.Dockerfile" <<'FBDOCKER'
# syntax=docker/dockerfile:1.7
# Fatanpur Bazaar website (Next.js standalone) — production image.
# NEXT_PUBLIC_* build ke waqt bundle me jaate hain, isliye build-args hain.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_BUILD_OFFLINE=1 NODE_OPTIONS=--max-old-space-size=2048
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages packages
COPY apps/web apps/web
ARG NEXT_PUBLIC_SITE_URL=https://fatanpurbazaar.com
ARG NEXT_PUBLIC_API_URL=https://api.fatanpurbazaar.com
ARG NEXT_PUBLIC_SOCKET_URL=https://api.fatanpurbazaar.com
ARG NEXT_PUBLIC_SOCKET_PATH=/socket
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY=
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL} \
    NEXT_PUBLIC_SOCKET_PATH=${NEXT_PUBLIC_SOCKET_PATH} \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY=${NEXT_PUBLIC_VAPID_PUBLIC_KEY} \
    API_INTERNAL_URL=http://api:3000
RUN npm run build:types && npm run build --workspace=apps/web

FROM ${NODE_IMAGE} AS runtime
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends tzdata \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production TZ=Asia/Kolkata NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 PORT=3000 \
    NODE_OPTIONS="--max-old-space-size=384 --max-semi-space-size=16"
# P12b: bina seema ke 50 log ek saath aane par website 1.3 GB RAM tak chali jaati thi; seema ke saath 250-450 MB, speed wahi (naapa)
WORKDIR /app
# standalone monorepo shape rakhta hai: /app/apps/web/server.js + /app/node_modules
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
# ISR cache disk par likhta hai
RUN mkdir -p /app/apps/web/.next/cache && chown -R node:node /app/apps/web/.next
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
FBDOCKER
cat >"$1/.dockerignore" <<'FBDOCKER'
# Docker build context — sirf source jaaye. Secrets, builds, APKs, mobile kabhi nahi.
**/node_modules
**/.next
**/dist
**/dist-spec
release
**/*.apk
**/*.aab
**/*.tgz
**/*.zip
**/*.log
**/crash_log*.txt
**/.env
**/.env.*
!**/.env.example
**/firebase-service-account*.json
apps/mobile
apps/api/storage
**/tsconfig.tsbuildinfo
.git
_claude-sync
_purani-files-hata-sakte-hain
FBDOCKER
}

upgrade_fatanpur() { # dir — purane setup ko naye par laao, data/secrets chhue bina
local d=$1
if [[ -f $d/compose.yaml ]] && ! grep -q 'fb-compose v2' "$d/compose.yaml"; then
  mv "$d/compose.yaml" "$d/compose.yaml.bak-$(date +%Y%m%d-%H%M%S)"
  fatanpur_compose >"$d/compose.yaml"; chmod 644 "$d/compose.yaml"
  log "compose.yaml v2 par (purana .bak me)"
fi
if grep -q '^API_IMAGE=ghcr.io/CHANGE_ME' "$d/.env" 2>/dev/null; then
  sed -i 's|^API_IMAGE=.*|API_IMAGE=fatanpur-api|; s|^WEB_IMAGE=.*|WEB_IMAGE=fatanpur-web|; /^WORKER_CMD=/d' "$d/.env"
  log ".env: local image naam"
fi
grep -q '^GIT_REPO=' "$d/.env" || { echo 'GIT_REPO=https://github.com/ashish20013/Fatanpur_Bazaar.git' >>"$d/.env"; log ".env: GIT_REPO joda"; }
grep -q '^NEXT_PUBLIC_VAPID_PUBLIC_KEY=' "$d/.env" || echo 'NEXT_PUBLIC_VAPID_PUBLIC_KEY=' >>"$d/.env"
# api/worker container `node` user (uid 1000) ke roop me storage me likhte hain
chown -R 1000:1000 "$d/storage"
}

for p in "${PROJECTS[@]}"; do
  d="$ROOT/$p"
  install -d -m 750 "$d"; install -d -m 755 "$d/mariadb" "$d/mariadb/conf.d"
  install -d -m 700 "$d/backups" "$d/backups/db" "$d/backups/media"
  mariadb_cnf | write_if_absent "$d/mariadb/conf.d/10-project.cnf" 644
  project_env "$p" | write_if_absent "$d/.env" 600
  if [[ $p == fatanpurbazaar ]]; then
    install -d -m 750 "$d/storage"
    fatanpur_compose | write_if_absent "$d/compose.yaml" 644
    fatanpur_dockerfiles "$d/docker"
    upgrade_fatanpur "$d"
    printf '# API runtime env — shared hosting ke .env se aayega (P1). chmod 600.\n' | write_if_absent "$d/app.env" 600
    printf '# Web runtime env — P1 me bharega. chmod 600.\n' | write_if_absent "$d/web.env" 600
  else
    generic_compose "$p" "${DOMAIN[$p]}" | write_if_absent "$d/compose.yaml" 644
  fi
  touch "$d/releases.log"
done

# --------------------------------------------------------------------------- daily backup timer
cat >"$SYSTEMD_DIR/vps-backup.service" <<UNIT
[Unit]
Description=Har project ka DB + media backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=$ROOT/_infra/bin/vps-backup-all
Nice=10
IOSchedulingClass=idle
UNIT
cat >"$SYSTEMD_DIR/vps-backup.timer" <<'UNIT'
[Unit]
Description=Roz raat 01:00 IST backup

[Timer]
OnCalendar=*-*-* 01:00:00 Asia/Kolkata
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
UNIT
if [[ -z ${VPS_ROOT:-} ]]; then
  systemctl daemon-reload
  systemctl enable --now vps-backup.timer >/dev/null
  log "backup timer chalu (roz 01:00 IST)"

  # ------------------------------------------------------------------------- DBs start
  for p in "${PROJECTS[@]}"; do
    log "$p: db start"
    (cd "$ROOT/$p" && docker compose up -d db)
  done
  log "DB healthy hone ka intezaar…"
  for p in "${PROJECTS[@]}"; do
    for _ in $(seq 1 30); do
      s=$(cd "$ROOT/$p" && docker compose ps --format '{{.Health}}' db)
      [[ $s == healthy ]] && break; sleep 2
    done
    printf '   %-18s db: %s\n' "$p" "$s"
  done
fi
log "HO GAYA. Dekhne ke liye: vps-status"
