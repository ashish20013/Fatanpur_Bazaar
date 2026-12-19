#!/usr/bin/env bash
# =============================================================================
# callrelay — shared TURN/STUN relay for in-app audio/video calls of ALL projects (C139). Run by the OWNER, as root.
# Lives in /srv/callrelay; touches no app project, DB, Nginx or Docker daemon setting.
#
#   callrelay.sh check                       → before install: compose valid, IP on this machine, ports free, ufw on
#   callrelay.sh install                     → .env (first time), config, ufw rules, start, self-test
#   callrelay.sh add-tenant <name>           → new tenant (e.g. fbprod, fbstaging) + its own secret
#   callrelay.sh remove-tenant <name>        → revoke that tenant's secret (others keep working)
#   callrelay.sh tenants                     → list tenant names (never the secrets)
#   callrelay.sh selftest                    → a real relay session with a temporary tenant, then proves revoke works
#   callrelay.sh loadtest [sessions] [sec]   → N audio-like sessions (default 30 × 60 s): peak RAM vs limit, OOM,
#                                              packet loss, and site response time before/during (other services OK?)
#   callrelay.sh set <KEY> <value>           → change a limit in .env (RELAY_MEM=192m, RELAY_CPUS, RELAY_TOTAL_BPS, …) + apply
#   callrelay.sh status | usage              → running?, RAM/CPU, ports, traffic (total + per tenant, last 24 h)
#   callrelay.sh health-check                → one line + exit code (used by vps-health every 5 min)
#   callrelay.sh rollback [--purge]          → stop, close ports, then VERIFY nothing listens and no rule is left
# =============================================================================
set -euo pipefail
DIR=${CALLRELAY_DIR:-/srv/callrelay}
SRC="$(cd "$(dirname "$0")" && pwd)"
ENVF=$DIR/.env
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

defaults() {
  cat <<EOF
# callrelay settings — change with: callrelay.sh set KEY value
RELAY_DOMAIN=turn.shrigwal.com
RELAY_PUBLIC_IP=
RELAY_MIN_PORT=49160
RELAY_MAX_PORT=49260
RELAY_MEM=128m
RELAY_CPUS=0.5
# bytes/s — one session (256000 ≈ 2 Mbit/s: enough for video), and the whole relay (3000000 ≈ 24 Mbit/s)
RELAY_SESSION_BPS=256000
RELAY_TOTAL_BPS=3000000
RELAY_USER_QUOTA=6
# alert when incoming relay traffic is above this (Mbit/s, 5-min average) or RAM above this % of the limit
RELAY_ALERT_MBPS=20
RELAY_ALERT_MEM_PCT=85
# sites to time before/during the load test (space separated)
RELAY_PROBE_URLS="https://fatanpurbazaar.com/"
EOF
}
load() {
  [[ -f $ENVF ]] || die "pehle: callrelay.sh install"
  # shellcheck disable=SC1090
  set -a; . "$ENVF"; set +a
  [[ $RELAY_MIN_PORT =~ ^[0-9]+$ && $RELAY_MAX_PORT =~ ^[0-9]+$ && $RELAY_MIN_PORT -ge 1024 && $RELAY_MAX_PORT -gt $RELAY_MIN_PORT ]] || die "RELAY_MIN_PORT/RELAY_MAX_PORT galat"
  [[ $RELAY_DOMAIN =~ ^[a-z0-9.-]+$ ]] || die "RELAY_DOMAIN galat"
}
dc() { docker compose --project-directory "$DIR" -f "$DIR/compose.yaml" "$@"; }
rules() { echo "3478/udp" "3478/tcp" "$RELAY_MIN_PORT:$RELAY_MAX_PORT/udp"; }
listeners() {
  ss -Hlnup 2>/dev/null | awk -v a="$RELAY_MIN_PORT" -v b="$RELAY_MAX_PORT" '{n=split($4,x,":"); p=x[n]+0; if (p==3478 || (p>=a && p<=b)) print}'
  ss -Hlntp 2>/dev/null | awk '{n=split($4,x,":"); if (x[n]=="3478") print}'
}
ip_ok() { ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -qx "$RELAY_PUBLIC_IP"; }
realm_db() { echo "-b /var/lib/coturn/turndb -r $RELAY_DOMAIN"; }

render() {
  local tq=$(( RELAY_MAX_PORT - RELAY_MIN_PORT + 1 ))
  sed -e "s/__PUBLIC_IP__/$RELAY_PUBLIC_IP/g" -e "s/__DOMAIN__/$RELAY_DOMAIN/g" \
      -e "s/__MIN_PORT__/$RELAY_MIN_PORT/" -e "s/__MAX_PORT__/$RELAY_MAX_PORT/" \
      -e "s/__USER_QUOTA__/$RELAY_USER_QUOTA/" -e "s/__TOTAL_QUOTA__/$tq/" \
      -e "s/__SESSION_BPS__/$RELAY_SESSION_BPS/" -e "s/__TOTAL_BPS__/$RELAY_TOTAL_BPS/" \
      "$SRC/turnserver.conf.tmpl" > "$DIR/turnserver.conf"
  chmod 644 "$DIR/turnserver.conf"   # no secret inside (secrets are in data/turndb)
}

secret_new() { openssl rand -hex 32; }
add_tenant() {
  local n=$1 s
  [[ $n =~ ^[a-z0-9]{1,24}$ ]] || die "tenant naam: 1–24 chhote akshar/ank (jaise fbprod, fbstaging)"
  [[ -s $DIR/tenants/$n.secret ]] && die "tenant $n pehle se hai (badalna ho: remove-tenant $n, phir add-tenant $n)"
  s=$(secret_new)
  # shellcheck disable=SC2046
  dc exec -T turn turnadmin -s "$s" $(realm_db) >/dev/null
  (umask 077; printf '%s\n' "$s" > "$DIR/tenants/$n.secret")
  unset s
}
remove_tenant() {
  local n=$1
  [[ -s $DIR/tenants/$n.secret ]] || die "tenant $n nahi mila"
  # shellcheck disable=SC2046
  dc exec -T turn turnadmin -X "$(cat "$DIR/tenants/$n.secret")" $(realm_db) >/dev/null
  rm -f "$DIR/tenants/$n.secret"
}
cred() { # tenant ttl → "user pass" (same scheme as the apps: expiry:tenant-user, HMAC-SHA1, base64)
  local n=$1 ttl=$2 u
  u="$(( $(date +%s) + ttl )):$n-test"
  printf '%s %s\n' "$u" "$(printf '%s' "$u" | openssl dgst -binary -sha1 -hmac "$(cat "$DIR/tenants/$n.secret")" | openssl base64 -A)"
}
uclient() { # tenant sessions messages → turnutils_uclient output (relay to a test peer on this machine)
  local n=$1 m=$2 k=$3 c u p
  c=$(cred "$n" 600); u=${c% *}; p=${c#* }
  dc exec -T turn turnutils_uclient -u "$u" -w "$p" -m "$m" -n "$k" -l 170 -z 20 -e "$RELAY_PUBLIC_IP" -r 3480 "$RELAY_PUBLIC_IP" 2>&1 || true
}
with_peer() { # run "$@" while a test echo peer listens on PUBLIC_IP:3480 (local only — no ufw rule for it)
  dc exec -d -T turn turnutils_peer -L "$RELAY_PUBLIC_IP" -p 3480 >/dev/null
  sleep 1; "$@"; local r=$?
  dc exec -T turn sh -c 'kill $(pidof turnutils_peer) 2>/dev/null' || true
  return $r
}

case "${1:-}" in
  check)
    [[ -f $ENVF ]] && load || { set -a; eval "$(defaults)"; set +a; }
    ok=1
    docker compose version >/dev/null 2>&1 || { warn "docker compose nahi mila"; ok=0; }
    RELAY_MEM=${RELAY_MEM:-128m} docker compose --project-directory "$SRC" -f "$SRC/compose.yaml" config -q && say "compose.yaml theek" || { warn "compose.yaml galat"; ok=0; }
    if [[ -n ${RELAY_PUBLIC_IP:-} ]]; then ip_ok && say "IP $RELAY_PUBLIC_IP isi machine par hai" || { warn "IP $RELAY_PUBLIC_IP is machine ke interface par nahi (NAT?) — callrelay ko external-ip chahiye hoga, ruk jao"; ok=0; }
    else warn "RELAY_PUBLIC_IP abhi khali (install poochhega)"; fi
    l=$(listeners); [[ -z $l ]] && say "ports 3478 + $RELAY_MIN_PORT–$RELAY_MAX_PORT khaali" || { warn "ye port pehle se kisi ke paas:"; echo "$l"; ok=0; }
    ufw status | grep -q "Status: active" && say "ufw chalu" || { warn "ufw band — ports ka niyam lagu nahi hoga"; ok=0; }
    getent hosts "$RELAY_DOMAIN" >/dev/null && say "DNS: $RELAY_DOMAIN → $(getent hosts "$RELAY_DOMAIN" | awk '{print $1}' | head -1)" || warn "DNS: $RELAY_DOMAIN abhi nahi milta (A record banana hai → VPS IP)"
    free -m | awk '/Mem:/{print "    RAM khaali: "$7" MB"}'
    (( ok )) && say "check PASS" || die "check FAIL — upar dekho" ;;

  install)
    install -d -m 750 "$DIR" "$DIR/tenants"
    if [[ ! -f $ENVF ]]; then
      (umask 077; defaults > "$ENVF")
      ip=${RELAY_PUBLIC_IP:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')}
      sed -i "s/^RELAY_PUBLIC_IP=.*/RELAY_PUBLIC_IP=$ip/" "$ENVF"
      say ".env bana — IP $ip (galat ho to: callrelay.sh set RELAY_PUBLIC_IP <ip>)"
    fi
    load; ip_ok || die "IP $RELAY_PUBLIC_IP is machine par nahi"
    [[ -z $(dc ps -q 2>/dev/null) && -n $(listeners) ]] && die "ports pehle se kisi aur ke paas — callrelay.sh check"
    # keep its own copy, so later commands and the 5-min health check don't depend on any project's checkout
    install -d -m 750 "$DIR/bin"
    if [[ $SRC != "$DIR/bin" ]]; then install -m 750 "$SRC/callrelay.sh" "$DIR/bin/"; install -m 644 "$SRC/compose.yaml" "$SRC/turnserver.conf.tmpl" "$DIR/bin/"; fi
    SRC=$DIR/bin
    printf '#!/bin/sh\nexec %s/bin/callrelay.sh health-check\n' "$DIR" > "$DIR/health-check"; chmod 750 "$DIR/health-check"
    install -m 644 "$SRC/compose.yaml" "$DIR/compose.yaml"
    install -d -m 750 "$DIR/data"
    uid=$(docker run --rm --entrypoint id "$(awk '/image:/{print $2; exit}' "$DIR/compose.yaml")" -u)
    chown "$uid" "$DIR/data"
    render
    for r in $(rules); do ufw allow "$r" comment 'callrelay' >/dev/null; done
    dc up -d --force-recreate; sleep 3
    dc ps --format '{{.Name}} {{.Status}}'
    docker image inspect --format 'image: {{index .RepoDigests 0}}' "$(awk '/image:/{print $2; exit}' "$DIR/compose.yaml")" | tee "$DIR/IMAGE_DIGEST"
    "$0" selftest
    say "Agla kadam: $DIR/bin/callrelay.sh add-tenant fbstaging   (live ke liye baad me: add-tenant fbprod)" ;;

  add-tenant)
    load; add_tenant "${2:?tenant name}"
    say "tenant ${2} bana. Us project ke Global Admin → Integrations me bharein:"
    echo "    Call relay (TURN) URL  = turn:$RELAY_DOMAIN:3478?transport=udp,turn:$RELAY_DOMAIN:3478?transport=tcp"
    echo "    STUN URLs              = stun:$RELAY_DOMAIN:3478"
    echo "    tenant name            = ${2}"
    echo "    Call relay secret      = khud dekhein: sudo cat $DIR/tenants/${2}.secret   (yahan print nahi hota)" ;;
  remove-tenant) load; remove_tenant "${2:?tenant name}"; say "tenant ${2} ka secret radd — uske naye call relay nahi honge" ;;
  tenants) load; ls -1 "$DIR/tenants" 2>/dev/null | sed 's/\.secret$//' ;;

  selftest)
    load
    t=selftest$RANDOM; add_tenant "$t"
    out=$(with_peer uclient "$t" 1 50)
    echo "$out" | grep -E "Total transmit time|Total lost packets|Average round trip delay|ERROR|error" | head -5
    if echo "$out" | grep -q "Total lost packets"; then say "relay session PASS (sahi secret)"; r1=1; else warn "relay session FAIL"; r1=0; fi
    c=$(cred "$t" 600)   # credential signed BEFORE the revoke
    remove_tenant "$t"
    u=${c% *}; p=${c#* }
    out2=$(with_peer dc exec -T turn turnutils_uclient -u "$u" -w "$p" -m 1 -n 5 -l 170 -e "$RELAY_PUBLIC_IP" -r 3480 "$RELAY_PUBLIC_IP" 2>&1 || true)
    if echo "$out2" | grep -q "Total lost packets"; then warn "revoke FAIL — hataya gaya secret ab bhi chal raha hai"; r2=0; else say "revoke PASS (hataye secret se relay nahi mila)"; r2=1; fi
    (( r1 && r2 )) && say "selftest PASS" || die "selftest FAIL" ;;

  loadtest)
    load
    n=${2:-30}; secs=${3:-60}; msgs=$(( secs * 50 ))
    t=load$RANDOM; add_tenant "$t"
    probe() { for u in $RELAY_PROBE_URLS; do for _ in 1 2 3 4 5; do curl -s -o /dev/null -m 10 -w '%{time_total}\n' "$u"; done; done | sort -n | awk '{a[NR]=$1}END{i=int(NR*0.8+0.99); if(i<1)i=1; printf "%s", a[i]}'; }
    before=$(probe)
    say "load: $n sessions × ${secs}s (50 packets/s × 170 B each — voice jaisa)"
    lim=$(docker inspect -f '{{.HostConfig.Memory}}' "$(dc ps -q turn)")
    peak=0; : > /tmp/callrelay.mem
    ( while sleep 1; do docker stats --no-stream --format '{{.MemUsage}} {{.CPUPerc}}' "$(dc ps -q turn)" >> /tmp/callrelay.mem 2>/dev/null || break; done ) & smp=$!
    ( sleep $(( secs / 2 )); probe > /tmp/callrelay.probe ) & prp=$!
    out=$(with_peer uclient "$t" "$n" "$msgs")
    wait $prp || true; kill $smp 2>/dev/null || true
    remove_tenant "$t"
    peak=$(awk '{v=$1; u=v; gsub(/[0-9.]/,"",u); gsub(/[A-Za-z]/,"",v); m=(u=="GiB")?v*1024:(u=="KiB")?v/1024:v; if(m>p)p=m}END{printf "%.0f", p}' /tmp/callrelay.mem)
    cpu=$(awk '{gsub("%","",$4); if($4>c)c=$4}END{printf "%.0f", c}' /tmp/callrelay.mem)
    oom=$(docker inspect -f '{{.State.OOMKilled}}' "$(dc ps -q turn)")
    during=$(cat /tmp/callrelay.probe 2>/dev/null || echo "?")
    echo
    echo "    sessions        : $n × ${secs}s"
    echo "    RAM peak        : ${peak} MB of $(( lim / 1024 / 1024 )) MB limit ($(( peak * 100 / (lim / 1024 / 1024) ))%)"
    echo "    CPU peak        : ${cpu}% (limit ${RELAY_CPUS} CPU = $(awk -v c="$RELAY_CPUS" 'BEGIN{print c*100}')%)"
    echo "    OOM killed      : $oom"
    if echo "$out" | grep -q "Total lost packets"; then
      echo "$out" | grep -E "Total lost packets|Average round trip delay" | sed 's/^/    /'
    else
      warn "load client ne packet-loss nahi bataya — uske aakhri sandesh:"; echo "$out" | tail -8 | sed 's/^/    /'
    fi
    echo "    site p80 (s)    : before $before · during $during   ($RELAY_PROBE_URLS)"
    if [[ $oom == true || $(( peak * 100 / (lim / 1024 / 1024) )) -ge $RELAY_ALERT_MEM_PCT ]]; then
      warn "RAM kam — badhaiye: callrelay.sh set RELAY_MEM 192m   (phir loadtest dobara)"; exit 1
    fi
    say "loadtest PASS" ;;

  set)
    load; k=${2:?KEY}; v=${3:?value}
    grep -q "^$k=" "$ENVF" || die "$k nahi pehchana (cat $ENVF dekhein)"
    [[ $v =~ ^[A-Za-z0-9.:/\ _-]+$ ]] || die "value me ajeeb akshar"
    old=$(grep "^$k=" "$ENVF"); old=${old#*=}
    [[ $k == RELAY_MIN_PORT || $k == RELAY_MAX_PORT ]] && for r in $(rules); do ufw delete allow "$r" >/dev/null 2>&1 || true; done
    sed -i "s|^$k=.*|$k=$v|" "$ENVF"; load
    [[ $k == RELAY_MIN_PORT || $k == RELAY_MAX_PORT ]] && for r in $(rules); do ufw allow "$r" comment 'callrelay' >/dev/null; done
    render; dc up -d --force-recreate; say "$k=$v laga diya (pehle: $old)" ;;

  status)
    load
    dc ps --format '{{.Name}} {{.Status}}' || true
    docker stats --no-stream --format '{{.Name}} RAM={{.MemUsage}} CPU={{.CPUPerc}}' "$(dc ps -q turn 2>/dev/null)" 2>/dev/null || echo "not running"
    echo "listening:"; listeners | awk '{print "   "$1" "$4}' | sort -u | head -5
    echo "ufw:"; ufw status | grep callrelay || echo "   (koi niyam nahi)"
    echo "tenants: $(ls -1 "$DIR/tenants" 2>/dev/null | sed 's/\.secret$//' | tr '\n' ' ')" ;;

  usage)
    load
    echo "incoming relay traffic since the ufw rules were added (bytes):"
    iptables -L ufw-user-input -v -n -x 2>/dev/null | awk -v a="$RELAY_MIN_PORT" '/3478|'"$RELAY_MIN_PORT"'/{s+=$2}END{printf "   %d bytes (%.1f MB)\n", s, s/1048576}'
    echo "per tenant, sessions closed in the last 24 h (received + sent):"
    docker logs --since 24h "$(dc ps -q turn)" 2>&1 | grep -o 'usage: realm=<[^>]*>, username=<[^>]*>, rp=[0-9]*, rb=[0-9]*, sp=[0-9]*, sb=[0-9]*' \
      | sed -E 's/.*username=<[0-9]+:([a-z0-9]+)-[^>]*>, rp=[0-9]+, rb=([0-9]+), sp=[0-9]+, sb=([0-9]+)/\1 \2 \3/' \
      | awk '{b[$1]+=$2+$3; n[$1]++}END{for(k in b) printf "   %-12s %6d sessions  %8.1f MB\n", k, n[k], b[k]/1048576; if(!length(b)) print "   (koi session nahi)"}' ;;

  health-check)
    load
    id=$(dc ps -q turn 2>/dev/null); [[ -n $id ]] || { echo "callrelay band hai"; exit 1; }
    [[ $(docker inspect -f '{{.State.Running}} {{.State.OOMKilled}}' "$id") == "true false" ]] || { echo "callrelay: running/OOM problem"; exit 1; }
    lim=$(docker inspect -f '{{.HostConfig.Memory}}' "$id")
    used=$(docker stats --no-stream --format '{{.MemUsage}}' "$id" | awk '{v=$1; u=v; gsub(/[0-9.]/,"",u); gsub(/[A-Za-z]/,"",v); printf "%.0f", (u=="GiB")?v*1073741824:(u=="KiB")?v*1024:v*1048576}')
    mp=$(( used * 100 / lim ))
    now=$(date +%s); bytes=$(iptables -L ufw-user-input -v -n -x 2>/dev/null | awk '/3478|'"$RELAY_MIN_PORT"'/{s+=$2}END{print s+0}')
    st=$DIR/.traffic; read -r t0 b0 < "$st" 2>/dev/null || { t0=$now; b0=$bytes; }
    echo "$now $bytes" > "$st"
    dt=$(( now - t0 )); (( dt > 0 && bytes >= b0 )) && mbps=$(( (bytes - b0) * 8 / dt / 1000000 )) || mbps=0
    msg="callrelay RAM ${mp}% · incoming ${mbps} Mbit/s · tenants $(ls -1 "$DIR/tenants" | wc -l)"
    echo "$msg"
    (( mp < RELAY_ALERT_MEM_PCT && mbps < RELAY_ALERT_MBPS )) ;;

  rollback)
    load
    dc down --remove-orphans 2>/dev/null || true
    for r in $(rules); do ufw delete allow "$r" >/dev/null 2>&1 || true; done
    sleep 1
    l=$(listeners); left=$(ufw status | grep callrelay || true)
    if [[ -z $l && -z $left ]]; then say "rollback PASS — 3478 + $RELAY_MIN_PORT–$RELAY_MAX_PORT par koi nahi sun raha, ufw me callrelay ka koi niyam nahi"
    else warn "rollback adhoora:"; echo "$l"; echo "$left"; exit 1; fi
    rm -f "$DIR/health-check"   # vps-health stops checking it
    if [[ ${2:-} == --purge ]]; then rm -rf "$DIR/data" "$DIR/tenants" "$DIR/turnserver.conf" "$DIR/.traffic"; say "data + tenants bhi hataye (.env, bin aur compose rakhe)"; fi
    warn "Har project ke Global Admin me turn_url khali kar dein (warna call sirf seedhe/STUN se judegi)" ;;

  *) sed -n '2,20p' "$0"; exit 2 ;;
esac
