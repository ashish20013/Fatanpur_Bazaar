#!/usr/bin/env bash
# =============================================================================
# vps-ram — RAM kam karna, aur har container ko uski seema me bandhna
#
#   bash vps-ram.sh show        abhi kaun kitni RAM le raha hai (kuch badalta nahi)
#   bash vps-ram.sh apply       neeche ke paanch kaam; pehle/baad ka naap dikhata hai
#   bash vps-ram.sh undo        sab wapas purani haalat me
#
#   1 swap 2 GB (sirf bheed ke waqt ka gadda)      2 khaali pade database band (data disk par surakshit)
#   3 Netdata: seekhne wala hissa aur bekaar plugin band   4 staging database chhota
#   5 dukan aur staging: har container ki RAM/process seema, kam health jaanch,
#     aur website ke container ka internet band (use sirf API chahiye)
#
# Nahi chhoota: live database ka data ya setting, Shrigwal ka chalta stack, Nginx, firewall.
# Kaam 5 har stack ko ek baar dobara banata hai: 10-30 second ruk sakta hai. Kam bheed me chalao.
# =============================================================================
set -euo pipefail

ROOT=${VPS_ROOT:-/srv}
STATE=$ROOT/_infra/ram
SWAP=/swapfile-vps
SPARE_DBS=(shrigwal badshahpurbazaar)      # vps-setup.sh ke banaye khaali stack
STACKS=(fatanpurbazaar fbstaging)

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

used_mb() { awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{printf "%d", (t-a)/1024}' /proc/meminfo; }
dc() { (cd "$1" && shift && docker compose "$@"); }

show() {
  free -m | sed -n '1,3p'; echo
  docker stats --no-stream --format '{{.MemUsage}}\t{{.CPUPerc}}\t{{.Name}}' | sort -hr
}

wait_healthy() { # container
  local s
  for _ in $(seq 1 45); do
    s=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2>/dev/null || echo none)
    [[ $s == healthy || $s == running ]] && return 0; sleep 2
  done
  return 1
}

# ----------------------------------------------------------------------------- 1. swap
swap_on() {
  if [[ $(awk 'END{print NR}' /proc/swaps) -gt 1 ]]; then say "1/5 swap pehle se hai"; return; fi
  fallocate -l 2G "$SWAP"; chmod 600 "$SWAP"; mkswap "$SWAP" >/dev/null; swapon "$SWAP"
  grep -q "^$SWAP " /etc/fstab || echo "$SWAP none swap sw 0 0" >>/etc/fstab
  echo 'vm.swappiness = 10' >/etc/sysctl.d/90-vps-ram.conf; sysctl -q -p /etc/sysctl.d/90-vps-ram.conf
  say "1/5 swap 2 GB chalu"
}
swap_off() {
  [[ -f $SWAP ]] || return 0
  swapoff "$SWAP" 2>/dev/null || true; sed -i "\#^$SWAP #d" /etc/fstab; rm -f "$SWAP" /etc/sysctl.d/90-vps-ram.conf
}

# ----------------------------------------------------------------------------- 2. khaali database
# Band project ka backup purana hona galat alert deta; vps-health use chhod de.
health_skips_paused() {
  local h=$ROOT/_infra/bin/vps-health
  [[ -f $h ]] && ! grep -q '\.paused' "$h" && sed -i 's|^  \[\[ -d $d \]\] .. continue; p=|  [[ -e ${d%/backups/db}/.paused ]] \&\& continue\n&|' "$h"
  true
}
spare_off() {
  local p d services tables
  for p in "${SPARE_DBS[@]}"; do
    d=$ROOT/$p; [[ -f $d/compose.yaml ]] || continue
    [[ $(docker inspect -f '{{.State.Running}}' "$p-db-1" 2>/dev/null) == true ]] || { say "2/5 $p: database pehle se band"; continue; }
    services=$(dc "$d" config --services | paste -sd' ')
    tables=$(dc "$d" exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema NOT IN (\"mysql\",\"sys\",\"information_schema\",\"performance_schema\")"' | tr -dc 0-9)
    if [[ $services == db && $tables == 0 ]]; then
      dc "$d" down >/dev/null 2>&1; touch "$d/.paused"; health_skips_paused; say "2/5 $p: khaali tha (0 table), band kiya. Zaroorat ho to: cd $d && docker compose up -d db"
    else
      warn "2/5 $p: khaali nahi (services: $services, table: ${tables:-?}) — chhoda"
    fi
  done
}
spare_on() { local p; for p in "${SPARE_DBS[@]}"; do [[ -f $ROOT/$p/.paused ]] && { rm -f "$ROOT/$p/.paused"; dc "$ROOT/$p" up -d db >/dev/null 2>&1; }; done; true; }

# ----------------------------------------------------------------------------- 3. Netdata
netdata_small() {
  local n=$ROOT/_infra/netdata; [[ -f $n/netdata.conf ]] || { say "3/5 Netdata nahi hai"; return; }
  [[ -f $STATE/netdata.conf ]] || cp "$n/netdata.conf" "$STATE/netdata.conf"
  cat >"$n/netdata.conf" <<'EOF'
[web]
    bind to = 127.0.0.1:19999
[db]
    # ~14 din detail; disk seemit
    dbengine tier 0 disk space MB = 512
    update every = 2
[ml]
    enabled = no
[plugins]
    netflow = no
    otel = no
    otel-signal-viewer = no
    network-viewer = no
    systemd-journal = no
    systemd-units = no
    statsd = no
    perf = no
    slabinfo = no
    ioping = no
    tc = no
    python.d = no
    charts.d = no
    scripts.d = no
EOF
  docker restart netdata >/dev/null
  for _ in $(seq 1 30); do curl -sf -m2 http://127.0.0.1:19999/api/v1/info >/dev/null && break; sleep 2; done
  if curl -sf -m2 http://127.0.0.1:19999/api/v1/info >/dev/null; then say "3/5 Netdata chhota kiya"
  else cp "$STATE/netdata.conf" "$n/netdata.conf"; docker restart netdata >/dev/null; warn "3/5 Netdata nayi setting par nahi chala, purani wapas"; fi
}
netdata_back() { [[ -f $STATE/netdata.conf ]] || return 0; cp "$STATE/netdata.conf" "$ROOT/_infra/netdata/netdata.conf"; docker restart netdata >/dev/null; }

# ----------------------------------------------------------------------------- 4 + 5. dukan aur staging
limits_yaml() { # stack
  local db_mem=768m; [[ $1 == fbstaging ]] && db_mem=384m
  cat <<YML
# vps-ram.sh ne likha. Hatana: bash vps-ram.sh undo
services:
  db:
    mem_limit: $db_mem
    healthcheck: { interval: 30s }
  api:
    mem_limit: 512m
    pids_limit: 200
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    networks: [front]
    healthcheck: { interval: 30s }
  worker:
    mem_limit: 512m
    pids_limit: 200
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
  web:
    mem_limit: 512m
    pids_limit: 100
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    tmpfs: ["/tmp:size=32m,noexec,nosuid,nodev"]
    # Website ko bahar ke internet ki zaroorat nahi: sirf API se baat karti hai.
    networks: !override [front]
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/robots.txt').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
      interval: 60s
networks:
  front:
    driver_opts: { com.docker.network.bridge.enable_ip_masquerade: "false" }
YML
}
stack_ok() { # stack
  local d=$ROOT/$1 api web
  api=$(grep -E '^API_PORT=' "$d/.env" | cut -d= -f2); web=$(grep -E '^WEB_PORT=' "$d/.env" | cut -d= -f2)
  wait_healthy "$1-api-1" && wait_healthy "$1-web-1" \
    && [[ $(curl -s -o /dev/null -m 15 -w '%{http_code}' "http://127.0.0.1:$api/v1/health") == 200 ]] \
    && [[ $(curl -s -o /dev/null -m 15 -w '%{http_code}' "http://127.0.0.1:$web/") == 200 ]]
}
stack_tight() {
  local p=$1 d=$ROOT/$1 cnf
  [[ -f $d/compose.yaml ]] || return 0
  [[ $(docker inspect -f '{{.State.Running}}' "$p-web-1" 2>/dev/null) == true ]] || { warn "$p: website chal nahi rahi — chhoda"; return 0; }
  if [[ $p == fbstaging ]]; then
    cnf=$d/mariadb/conf.d/20-small.cnf
    printf '[mysqld]\ninnodb_buffer_pool_size = 96M\nmax_connections = 40\ntable_open_cache = 400\n' >"$cnf"; chmod 644 "$cnf"
    say "4/5 staging database: 256 MB se 96 MB"
  fi
  local geo=''; grep -q georoute "$d/compose.override.yaml" 2>/dev/null && geo=1 # georoute.sh attach uses the same file
  limits_yaml "$p" >"$d/compose.override.yaml"
  if [[ -n $geo ]]; then
    sed -i 's/^    networks: \[front\]$/    networks: [front, georoute]/' "$d/compose.override.yaml"
    echo '  georoute: { external: true } # georoute-attach' >>"$d/compose.override.yaml"
  fi
  if ! dc "$d" --profile app config -q; then rm -f "$d/compose.override.yaml"; die "$p: compose jaanch fail, kuch nahi badla"; fi
  [[ $p == fbstaging ]] && dc "$d" restart db >/dev/null 2>&1
  dc "$d" --profile app up -d >/dev/null 2>&1 || true
  if stack_ok "$p"; then say "5/5 $p: seema lag gayi, website aur API 200"
  else
    rm -f "$d/compose.override.yaml" "$d/mariadb/conf.d/20-small.cnf"
    dc "$d" --profile app up -d >/dev/null 2>&1 || true
    stack_ok "$p" && warn "$p: seema ke saath theek nahi chala, purani haalat wapas (200)" || die "$p: website/API jawab nahi de rahi — output bhej do"
  fi
}
stack_back() {
  local d=$ROOT/$1; [[ -f $d/compose.override.yaml ]] || return 0
  rm -f "$d/compose.override.yaml" "$d/mariadb/conf.d/20-small.cnf"
  [[ $1 == fbstaging ]] && dc "$d" restart db >/dev/null 2>&1
  dc "$d" --profile app up -d >/dev/null 2>&1; stack_ok "$1" && say "$1: purani haalat" || warn "$1: jaancho"
}

case "${1:-}" in
  show) show ;;
  apply)
    mkdir -p "$STATE"; before=$(used_mb); show; echo
    swap_on; spare_off; netdata_small
    for p in fbstaging fatanpurbazaar; do stack_tight "$p"; done
    sleep 20; echo; show; echo
    say "istemal me RAM: pehle $before MB, ab $(used_mb) MB. Ek ghante baad 'bash vps-ram.sh show' se dobara dekho."
    ;;
  undo) for p in "${STACKS[@]}"; do stack_back "$p"; done; netdata_back; spare_on; swap_off; say "sab wapas" ;;
  *) sed -n '3,17p' "$0"; exit 1 ;;
esac
