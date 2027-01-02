#!/usr/bin/env bash
# =============================================================================
# vps-monitor — (1) email alerts  (2) Netdata dashboard: https://<VPS hostname> (kisi project ke domain par nahi)
#
#   bash vps-monitor.sh install     → sab ek baar me (Gmail app password + dashboard password poochega)
#   vps-health                      → abhi saare checks chalao (timer har 5 min yahi chalata hai)
#   vps-health test-mail            → test email bhejo
#
# Alerts (sirf badlav par mail: ❌ toota / ✅ theek hua; toota rahe to har 6 ghante yaad):
#   website / API+DB down · container band/unhealthy · disk > 85% · RAM < 10% khaali · swap > 50%
#   OOM kill · raat ka backup 26 ghante se purana · Drive backup 26 ghante se purana · SSL < 14 din
#   /srv/*/health-check (jaise callrelay: RAM % aur relay traffic seema se upar)
#   website ke container me node ke siva koi program (ghuspaith ka nishaan)
# Thresholds: /srv/_infra/monitor.conf (badalne ke liye script dobara nahi chalana)
# Dashboard: Netdata (Docker, official image), sirf 127.0.0.1:19999 → Nginx + password + HTTPS
# =============================================================================
set -euo pipefail

ROOT=${VPS_ROOT:-/srv}
INFRA=$ROOT/_infra
ALERT_TO=${ALERT_TO:-infrastructure.24x7@gmail.com}
# Dashboard VPS ke apne naam par (Hostinger ka hostname) — kisi project/domain par nirbhar nahi.
# Badalna ho: MON_HOST=monitor.example.com bash vps-monitor.sh install
MON_HOST=${MON_HOST:-$(hostname -f)}
CERT_NAME=vps-monitor

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

# ----------------------------------------------------------------------------- 1. mail
setup_mail() {
  say "1/5 email (Gmail SMTP, msmtp)"
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq msmtp msmtp-mta ca-certificates >/dev/null
  if [[ -s /etc/msmtprc ]] && grep -q "$ALERT_TO" /etc/msmtprc; then
    say "   /etc/msmtprc pehle se hai (password dobara nahi poocha)"
  else
    echo "   Gmail ($ALERT_TO) ka 16 akshar ka APP PASSWORD daaliye (screen par nahi dikhega)."
    echo "   Abhi nahi hai to sirf Enter dabaiye — baaki sab lag jaayega, mail baad me: bash /root/vps-monitor.sh mail"
    local pw; read -r -s -p "   App password: " pw; echo
    pw=${pw// /}
    if [[ -z $pw ]]; then warn "email PENDING — baad me: bash /root/vps-monitor.sh mail"; return 0; fi
    [[ ${#pw} -eq 16 ]] || die "app password 16 akshar ka hota hai (spaces chhod kar) — dobara chalao"
    umask 077
    cat >/etc/msmtprc <<EOF
defaults
auth           on
tls            on
tls_trust_file /etc/ssl/certs/ca-certificates.crt
logfile        /var/log/msmtp.log
account        gmail
host           smtp.gmail.com
port           587
from           $ALERT_TO
user           $ALERT_TO
password       $pw
account default : gmail
EOF
    unset pw
    chmod 600 /etc/msmtprc
    touch /var/log/msmtp.log && chmod 600 /var/log/msmtp.log
  fi
}

# ----------------------------------------------------------------------------- 2. checks
write_health() {
  say "2/5 alert checks (vps-health, har 5 min)"
  install -d -m 755 "$INFRA/bin" /var/lib/vps-health
  [[ -f $INFRA/monitor.conf ]] || cat >"$INFRA/monitor.conf" <<EOF
# vps-health thresholds — yahan badliye, script dobara chalane ki zaroorat nahi
ALERT_TO=$ALERT_TO
URLS="https://fatanpurbazaar.com/ https://api.fatanpurbazaar.com/v1/health"
DISK_MAX_PCT=85
RAM_MIN_AVAIL_PCT=10
SWAP_MAX_PCT=50
BACKUP_MAX_AGE_H=26
OFFSITE_MAX_AGE_H=26
CERT_MIN_DAYS=14
REMIND_EVERY_H=6
EOF
  cat >"$INFRA/bin/vps-health" <<'SH'
#!/usr/bin/env bash
# vps-health: checks → sirf badlav par email. State: /var/lib/vps-health/<check>
set -uo pipefail
ROOT=${VPS_ROOT:-/srv}
source "$ROOT/_infra/monitor.conf"
S=/var/lib/vps-health; mkdir -p "$S"
HOST=$(hostname -s); NOW=$(date +%s)
declare -a FAILS=() OKS=()

mail() { # subject body  (msmtp set na ho to sirf log — email baad me set hoga)
  [[ -s /etc/msmtprc ]] || { echo "(email abhi set nahi: $1)" >&2; return 0; }
  printf 'To: %s\nFrom: %s\nSubject: %s\nContent-Type: text/plain; charset=UTF-8\n\n%s\n\n— %s · %s IST\n' \
    "$ALERT_TO" "$ALERT_TO" "$1" "$2" "$HOST" "$(TZ=Asia/Kolkata date '+%d %b %Y %H:%M')" | msmtp -t
}
# result <id> <ok:0|1> <message>
result() {
  local id=$1 ok=$2 msg=$3 f="$S/$1"
  if (( ok )); then
    [[ -f $f ]] && { OKS+=("✅ $msg"); rm -f "$f"; }
  else
    if [[ ! -f $f ]] || (( NOW - $(stat -c %Y "$f") >= REMIND_EVERY_H*3600 )); then FAILS+=("❌ $msg"); echo "$msg" >"$f"; fi
  fi
  printf '%s %-14s %s\n' "$( ((ok)) && echo OK || echo FAIL)" "$id" "$msg"
}

# 1. website + API (asli DNS + SSL ke raaste, jaise grahak dekhta hai)
i=0; for u in $URLS; do i=$((i+1))
  body=$(curl -s -m 20 -w '\n%{http_code}' "$u" 2>/dev/null); code=${body##*$'\n'}
  ok=0; [[ $code == 200 ]] && ok=1
  [[ $u == */health && $ok == 1 && $body != *'"db":"up"'* ]] && ok=0
  result "url$i" $ok "$u → HTTP ${code:-000}"
done

# 2. containers (har compose project)
if command -v docker >/dev/null; then
  if ps_out=$(docker ps -a --filter label=com.docker.compose.project --format '{{.Names}} {{.State}} {{.Status}}' 2>&1); then
    bad=$(grep -v -- '-run-' <<<"$ps_out" | awk '$2!="running" || /unhealthy/ {print $1" ("$2")"}' | tr '\n' ' ')
  else bad="Docker hi jawab nahi de raha"; fi
  result containers $([[ -z $bad ]] && echo 1 || echo 0) "containers: ${bad:-sab chal rahe}"
fi

# 3. disk / RAM / swap
d=$(df --output=pcent / | tail -1 | tr -dc 0-9)
result disk $(( d <= DISK_MAX_PCT )) "disk / ${d}% bhara (seema ${DISK_MAX_PCT}%)"
read -r mt ma st sf < <(awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}/SwapTotal/{s=$2}/SwapFree/{f=$2}END{print t,a,s,f}' /proc/meminfo)
ra=$(( ma*100/mt )); result ram $(( ra >= RAM_MIN_AVAIL_PCT )) "RAM khaali ${ra}% (seema ${RAM_MIN_AVAIL_PCT}%)"
if (( st > 0 )); then su=$(( (st-sf)*100/st )); result swap $(( su <= SWAP_MAX_PCT )) "swap use ${su}% (seema ${SWAP_MAX_PCT}%)"; fi

# 4. OOM (event — pichhle 6 min me)
oom=$(journalctl -k --since "-6min" --no-pager 2>/dev/null | grep -ciE 'out of memory|oom-kill' || true)
(( oom > 0 )) && FAILS+=("❌ OOM: pichhle 6 min me $oom baar kernel ne process maara (RAM khatam)")
echo "$( ((oom)) && echo FAIL || echo OK) oom            $oom OOM events"

# 5. raat ka backup (har project jisme backups/db hai)
for d in "$ROOT"/*/backups/db; do
  [[ -e ${d%/backups/db}/.paused ]] && continue   # vps-ram.sh ne jaanbujh kar band kiya
  [[ -d $d ]] || continue; p=$(basename "$(dirname "$(dirname "$d")")")
  f=$(ls -1t "$d"/*.sql.gz 2>/dev/null | head -1)
  if [[ -n $f ]]; then age=$(( (NOW - $(stat -c %Y "$f"))/3600 )); else age=9999; fi
  result "backup-$p" $(( age <= BACKUP_MAX_AGE_H )) "$p ka aakhri DB backup ${age} ghante purana"
done

# 6. Google Drive (offsite) backup
if command -v vps-offsite >/dev/null && [[ -f /var/lib/vps-offsite.last ]]; then
  oa=$(( (NOW - $(date -d "$(cat /var/lib/vps-offsite.last)" +%s))/3600 ))
  result offsite $(( oa <= OFFSITE_MAX_AGE_H )) "Google Drive backup ${oa} ghante purana"
fi

# 6b. shared services' own checks (e.g. /srv/callrelay/health-check — RAM %, relay traffic, running, OOM)
for h in "$ROOT"/*/health-check; do
  [[ -x $h ]] || continue; hn=$(basename "$(dirname "$h")")
  if hmsg=$(timeout 30 "$h" 2>&1); then hok=1; else hok=0; fi
  result "$hn" $hok "$(tail -1 <<<"$hmsg")"
done

# 6c. website ke container me sirf node chalna chahiye. Koi aur program 5 second se zyada tike to koi andar hai.
others() { docker top "$1" -eo pid,args 2>/dev/null | awk 'NR>1 && $2 !~ /^(next-server|node|[^ ]*\/node|[^ ]*docker-init|[^ ]*tini)$/ {print $1}' | sort; }
if command -v docker >/dev/null; then
  for c in $(docker ps --format '{{.Names}}' | grep -E -- '-(web|admin)-[0-9]+$'); do
    first=$(others "$c"); stay=""
    [[ -n $first ]] && { sleep 5; stay=$(comm -12 <(echo "$first") <(others "$c") | grep -c .); }
    result "andar-$c" $([[ ${stay:-0} -eq 0 ]] && echo 1 || echo 0) "$c: andar ${stay:-0} anjaan program (0 hona chahiye)"
  done
fi

# 7. SSL certificates
for c in /etc/letsencrypt/live/*/cert.pem; do
  [[ -f $c ]] || continue; n=$(basename "$(dirname "$c")")
  left=$(( ($(date -d "$(openssl x509 -enddate -noout -in "$c" | cut -d= -f2)" +%s) - NOW)/86400 ))
  result "cert-$n" $(( left >= CERT_MIN_DAYS )) "SSL $n: $left din baaki"
done

# --- mail (sirf jab kuch badla)
if [[ ${1:-} == test-mail ]]; then
  mail "[VPS TEST] $HOST alerts kaam kar rahe hain" "Ye test email hai. Kuch gadbad hone par isi pate par alert aayega."; echo "test mail bheja → $ALERT_TO"; exit 0
fi
if (( ${#FAILS[@]} )); then
  mail "[VPS ALERT] $HOST: ${#FAILS[@]} problem" "$(printf '%s\n' "${FAILS[@]}")

Dekhne ke liye: https://$(hostname -f)  ·  VPS par: vps-status"
fi
if (( ${#OKS[@]} )); then
  mail "[VPS OK] $HOST: theek ho gaya" "$(printf '%s\n' "${OKS[@]}")"
fi
exit 0
SH
  chmod 755 "$INFRA/bin/vps-health"; ln -sfn "$INFRA/bin/vps-health" /usr/local/bin/vps-health
  cat >/etc/systemd/system/vps-health.service <<UNIT
[Unit]
Description=VPS health checks + email alerts
After=network-online.target
[Service]
Type=oneshot
ExecStart=$INFRA/bin/vps-health
UNIT
  cat >/etc/systemd/system/vps-health.timer <<'UNIT'
[Unit]
Description=VPS health har 5 minute
[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now vps-health.timer >/dev/null
}

# ----------------------------------------------------------------------------- 3. netdata
setup_netdata() {
  say "3/5 Netdata dashboard (Docker, sirf 127.0.0.1:19999)"
  local N=$INFRA/netdata; install -d -m 755 "$N"
  cat >"$N/netdata.conf" <<'EOF'
[web]
    bind to = 127.0.0.1:19999
[db]
    # ~14 din detail; disk seemit
    dbengine tier 0 disk space MB = 512
EOF
  cat >"$N/compose.yaml" <<'EOF'
# Netdata — poore VPS + har container ka CPU/RAM/disk/network. Sirf 127.0.0.1 par; bahar Nginx + password.
name: netdata
services:
  netdata:
    image: netdata/netdata:stable
    container_name: netdata
    pid: host
    network_mode: host
    restart: unless-stopped
    cap_add: [SYS_PTRACE, SYS_ADMIN]
    security_opt: [apparmor:unconfined]
    environment:
      DO_NOT_TRACK: "1"
      NETDATA_EXTRA_DEB_PACKAGES: ""
    volumes:
      - ./netdata.conf:/etc/netdata/netdata.conf:ro
      - netdataconfig:/etc/netdata
      - netdatalib:/var/lib/netdata
      - netdatacache:/var/cache/netdata
      - /:/host/root:ro,rslave
      - /etc/passwd:/host/etc/passwd:ro
      - /etc/group:/host/etc/group:ro
      - /etc/localtime:/etc/localtime:ro
      - /proc:/host/proc:ro
      - /sys:/host/sys:ro
      - /etc/os-release:/host/etc/os-release:ro
      - /var/log:/host/var/log:ro
      - /run/dbus:/run/dbus:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
volumes: { netdataconfig: {}, netdatalib: {}, netdatacache: {} }
EOF
  (cd "$N" && docker compose pull -q && docker compose up -d)
  local i; for i in $(seq 1 30); do curl -sf -m2 http://127.0.0.1:19999/api/v1/info >/dev/null && break; sleep 2; done
  curl -sf -m2 http://127.0.0.1:19999/api/v1/info >/dev/null && say "   Netdata chal raha hai (127.0.0.1:19999)" || die "Netdata start nahi hua — 'docker logs netdata --tail 30' bhejiye"
  [[ $(ss -ltn) == *0.0.0.0:19999* || $(ss -ltn) == *'[::]:19999'* || $(ss -ltn) == *'*:19999'* ]] && die "Netdata bahar khula hai — ruk gaya"
  true
}

# ----------------------------------------------------------------------------- 4. nginx + cert + password
setup_web() {
  say "4/5 $MON_HOST: password + SSL"
  if [[ ! -s /etc/nginx/monitor.htpasswd ]]; then
    echo "   Dashboard ke liye naya password banaiye (username: admin) — screen par nahi dikhega:"
    local a b; read -r -s -p "   Password: " a; echo; read -r -s -p "   Dobara: " b; echo
    [[ $a == "$b" && ${#a} -ge 10 ]] || die "dono password same aur kam se kam 10 akshar — dobara chalao"
    printf 'admin:%s\n' "$(openssl passwd -apr1 -stdin <<<"$a")" >/etc/nginx/monitor.htpasswd
    unset a b
    chown root:www-data /etc/nginx/monitor.htpasswd; chmod 640 /etc/nginx/monitor.htpasswd
  fi
  local bk=/root/nginx-backup-$(date +%Y%m%d-%H%M%S).tgz; tar czf "$bk" -C /etc nginx
  # pehle HTTP (certificate ke liye), phir HTTPS
  cat >/etc/nginx/sites-available/vps-monitor <<EOF
server {
    listen 80; listen [::]:80;
    server_name $MON_HOST;
    location ^~ /.well-known/acme-challenge/ { root /var/www/acme; default_type text/plain; }
    location / { return 301 https://\$host\$request_uri; }
}
EOF
  ln -sfn /etc/nginx/sites-available/vps-monitor /etc/nginx/sites-enabled/vps-monitor
  nginx -t 2>/dev/null && systemctl reload nginx || { rm -rf /etc/nginx; tar xzf "$bk" -C /etc; systemctl reload nginx; die "nginx config galat — purani wapas"; }
  sleep 2
  local myip; myip=$(hostname -I | awk '{print $1}')
  [[ $(dig +short A "$MON_HOST" @1.1.1.1 | tail -1) == "$myip" ]] || warn "$MON_HOST is VPS ($myip) par nahi dikh raha — certificate fail ho sakta hai"
  certbot certonly --webroot -w /var/www/acme --cert-name $CERT_NAME -d "$MON_HOST" \
    --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx" \
    || die "$MON_HOST ka certificate nahi mila"
  cat >/etc/nginx/snippets/vps-monitor-tls.conf <<TLS
ssl_certificate     /etc/letsencrypt/live/$CERT_NAME/fullchain.pem;
ssl_certificate_key /etc/letsencrypt/live/$CERT_NAME/privkey.pem;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:MONSSL:2m;
ssl_session_timeout 1d;
ssl_session_tickets off;
TLS
  cat >>/etc/nginx/sites-available/vps-monitor <<EOF
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $MON_HOST;
    include /etc/nginx/snippets/vps-monitor-tls.conf;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Robots-Tag "noindex, nofollow" always;
    auth_basic "VPS monitor";
    auth_basic_user_file /etc/nginx/monitor.htpasswd;
    location / {
        proxy_pass http://127.0.0.1:19999;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_read_timeout 300s;
    }
}
EOF
  nginx -t 2>/dev/null && systemctl reload nginx || { rm -rf /etc/nginx; tar xzf "$bk" -C /etc; systemctl reload nginx; die "nginx HTTPS config galat — purani wapas"; }
  sleep 2
}

# ----------------------------------------------------------------------------- 5. test
final_test() {
  say "5/5 test"
  local c
  c=$(curl -s -o /dev/null -m10 -w '%{http_code}' --resolve $MON_HOST:443:127.0.0.1 https://$MON_HOST/ || true)
  [[ $c == 401 ]] && echo "   ✅ bina password: 401 (band)" || echo "   ❌ bina password: $c (401 chahiye)"
  source "$INFRA/monitor.conf"
  for u in $URLS; do
    c=$(curl -s -o /dev/null -m15 -w '%{http_code}' "$u" || true); echo "   $([[ $c == 200 ]] && echo ✅ || echo ❌) $u → $c"
  done
  echo; vps-health | sed 's/^/   /'
  if [[ -s /etc/msmtprc ]]; then
    vps-health test-mail >/dev/null 2>/tmp/mailerr && say "test email bheja → $ALERT_TO (Inbox/Spam dekhiye)" \
      || { cat /tmp/mailerr; tail -3 /var/log/msmtp.log 2>/dev/null; die "email nahi gaya — upar ka error bhejiye (password nahi)"; }
  else
    warn "email PENDING — checks chal rahe hain, mail baad me: bash /root/vps-monitor.sh mail"
  fi
  systemctl list-timers vps-health.timer --no-legend | sed 's/^/   timer: /'
  echo; say "HO GAYA. Dashboard: https://$MON_HOST  (user: admin)"
}

case "${1:-}" in
  install) setup_mail; write_health; setup_netdata; setup_web; final_test ;;
  mail)    setup_mail; [[ -s /etc/msmtprc ]] && vps-health test-mail ;;
  *) echo "use: bash $0 install | mail"; exit 1 ;;
esac
