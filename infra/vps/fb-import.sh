#!/usr/bin/env bash
# =============================================================================
# Fatanpur Bazaar: Hostinger SHARED hosting → VPS (data + secrets copy)
#
# Shared hosting par KUCH NAHI badalta — sirf padhta hai:
#   1. API + website ki .env (secrets: OTP/SMS, JWT, Firebase, EDGE_SECRET…)
#   2. Production database ka dump (mysqldump --single-transaction, live site chalti rehti hai)
#   3. storage/ (product photos, banners, prescriptions) — backups/logs chhod kar
# VPS par:
#   - /srv/fatanpurbazaar/app.env + web.env bante hain (DB_* aur paths VPS ke)
#   - DB khaali ho tabhi import (bhara ho to ruk jaata hai — kuch overwrite nahi)
#   - Dono taraf ki ginti (products, images, users, orders…) milayi jaati hai
#
# Chalao (VPS par, root):  bash /root/fb-import.sh
# Dobara taaza copy (domain modne se theek pehle):  bash /root/fb-import.sh --replace
#   → VPS DB ka backup → api/worker/web band → VPS DB khaali karke nayi copy → app wapas chalu
# Shared hosting ka SSH password EK baar poochega.
# =============================================================================
set -euo pipefail

SH_HOST=145.79.28.178
SH_PORT=65002
SH_USER=u831399409
API_ENV='domains/api.fatanpurbazaar.com/hbuilds/config/.env'
WEB_ENV='domains/fatanpurbazaar.com/hbuilds/config/.env'
SH_STORAGE='storage/fatanpur'

P=/srv/fatanpurbazaar
W=/root/fb-migrate
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "root se chalao"
REPLACE=0
case "${1:-}" in
  --replace) REPLACE=1 ;;
  "") ;;
  *) die "anjaan option: $1  (sirf --replace)" ;;
esac
if (( REPLACE )); then
  warn "VPS ka fatanpurbazaar database MITA KAR shared hosting ki taaza copy dali jaayegi."
  warn "Shared hosting (live site) par kuch nahi badlega. VPS DB ka backup pehle liya jaayega."
  read -r -p "Pakka? Likhiye  REPLACE fatanpurbazaar  : " ans
  [[ $ans == "REPLACE fatanpurbazaar" ]] || die "ruk gaya — kuch nahi badla"
fi
[[ -f $P/compose.yaml ]] || die "$P nahi mila — pehle vps-setup.sh"
command -v rsync >/dev/null || apt-get install -y -qq rsync >/dev/null
install -d -m 700 "$W"
cd "$W"

# --- ek hi SSH connection (password ek baar) -----------------------------------
CM="$W/cm.sock"
SSH=(ssh -p "$SH_PORT" -o ControlPath="$CM" -o StrictHostKeyChecking=accept-new)
say "Shared hosting se jud raha hoon ($SH_USER@$SH_HOST) — password maangega"
ssh -p "$SH_PORT" -o ControlMaster=yes -o ControlPath="$CM" -o ControlPersist=20m \
    -o StrictHostKeyChecking=accept-new -fN "$SH_USER@$SH_HOST"
trap 'ssh -o ControlPath="$CM" -O exit "$SH_USER@$SH_HOST" >/dev/null 2>&1 || true' EXIT
R() { "${SSH[@]}" "$SH_USER@$SH_HOST" "$@"; }

# --- 1. .env files ---------------------------------------------------------------
say "1/6 .env files copy (sirf padhna)"
R "test -f ~/$API_ENV" || die "API .env nahi mila: ~/$API_ENV"
R "cat ~/$API_ENV" >api.env.shared
R "test -f ~/$WEB_ENV && cat ~/$WEB_ENV" >web.env.shared || { warn "website .env nahi mila (~/$WEB_ENV)"; : >web.env.shared; }
chmod 600 ./*.env.shared

# .env ko bina shell-eval ke padhna (password me $ ` " ho sakte hain)
cat >envtool.py <<'PY'
import sys, shlex, re
def parse(path):
    out = {}
    for raw in open(path, encoding='utf-8', errors='replace'):
        line = raw.rstrip('\n').rstrip('\r')
        if not line.strip() or line.lstrip().startswith('#') or '=' not in line: continue
        k, v = line.split('=', 1); k = k.strip()
        if k.startswith('export '): k = k[7:].strip()
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'': v = v[1:-1]
        out[k] = v
    return out
def q(v):  # docker compose env_file: '…' = bilkul literal ($ interpolation nahi)
    if "'" not in v: return "'" + v + "'"
    return '"' + v.replace('\\', '\\\\').replace('"', '\\"').replace('$', '\\$') + '"'
cmd = sys.argv[1]
if cmd == 'dumpscript':   # remote par chalne wala script, creds shlex-quoted
    e = parse(sys.argv[2])
    q = {k: shlex.quote(e.get(k, '')) for k in ('DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD')}
    mode = sys.argv[3]
    print('set -e')
    print(f"export MYSQL_PWD={q['DB_PASSWORD']}")
    base = f"-h {q['DB_HOST'] or 'localhost'} -P {q['DB_PORT'] if e.get('DB_PORT') else '3306'} -u {q['DB_USER']}"
    if mode == 'dump':
        print(f"mysqldump {base} --single-transaction --quick --routines --triggers --no-tablespaces --hex-blob {q['DB_NAME']}")
    else:
        sql = ("SELECT 'tables',COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() "
               "UNION ALL SELECT 'products',COUNT(*) FROM products UNION ALL SELECT 'product_images',COUNT(*) FROM product_images "
               "UNION ALL SELECT 'categories',COUNT(*) FROM categories UNION ALL SELECT 'users',COUNT(*) FROM users "
               "UNION ALL SELECT 'orders',COUNT(*) FROM orders UNION ALL SELECT 'villages',COUNT(*) FROM villages "
               "UNION ALL SELECT 'settings',COUNT(*) FROM settings UNION ALL SELECT 'jobs_pending',COUNT(*) FROM jobs WHERE done_at IS NULL AND failed_at IS NULL")
        print(f"mysql {base} -N -B {q['DB_NAME']} -e {shlex.quote(sql)}")
        print("mysql --version")
elif cmd == 'appenv':     # shared API .env → VPS app.env (DB/paths VPS ke, baaki jaisa ka taisa)
    e = parse(sys.argv[2])
    drop = {'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'STORAGE_PATH', 'HOST', 'PORT', 'GIT_COMMIT', 'SETUP_TOKEN'}
    print('# Shared hosting ki API .env se banaya (fb-import). DB_* + STORAGE_PATH compose deta hai.')
    for k, v in e.items():
        if k in drop: continue
        print(f'{k}={q(v)}')
    if 'TRUST_PROXY' not in e: print('TRUST_PROXY=1')
elif cmd == 'webenv':
    e = parse(sys.argv[2])
    keep_runtime = ('EDGE_SECRET', 'EDGE_TRUSTED_HOPS', 'COOKIE_DOMAIN')
    print('# Shared hosting ki website .env se (fb-import). NEXT_PUBLIC_* image build me pehle se hain.')
    for k in keep_runtime:
        if k in e: print(f'{k}={q(e[k])}')
    if 'EDGE_TRUSTED_HOPS' not in e: print('EDGE_TRUSTED_HOPS=1')
elif cmd == 'keys':       # sirf naam, value kabhi nahi
    e = parse(sys.argv[2]); print(' '.join(sorted(e)))
elif cmd == 'get':
    print(parse(sys.argv[2]).get(sys.argv[3], ''))
PY

say "   API .env keys: $(python3 envtool.py keys api.env.shared | wc -w) · website .env keys: $(python3 envtool.py keys web.env.shared | wc -w)"
for k in DB_NAME DB_USER DB_PASSWORD JWT_SECRET JWT_REFRESH_SECRET APP_SECRET EDGE_SECRET; do
  [[ -n $(python3 envtool.py get api.env.shared "$k") ]] || die "shared API .env me $k khaali/nahi hai"
done
API_EDGE=$(python3 envtool.py get api.env.shared EDGE_SECRET); WEB_EDGE=$(python3 envtool.py get web.env.shared EDGE_SECRET)
[[ -z $WEB_EDGE || $API_EDGE == "$WEB_EDGE" ]] || warn "API aur website ka EDGE_SECRET alag hai — VPS par API wala dono me lagega"

FB=$(python3 envtool.py get api.env.shared FIREBASE_SERVICE_ACCOUNT)
if [[ -n $FB && ${FB:0:1} != '{' ]]; then
  warn "FIREBASE_SERVICE_ACCOUNT file path hai ($FB) — ise alag se laana padega (report me dikhega)"
fi

# --- 2. production DB counts + dump -------------------------------------------
say "2/6 Production DB ki ginti (shared)"
python3 envtool.py dumpscript api.env.shared count >count.sh
R 'bash -s' <count.sh | tee counts.shared.txt

say "3/6 Production DB dump (live site chalti rahegi — --single-transaction)"
python3 envtool.py dumpscript api.env.shared dump >dump.sh
R 'bash -s' <dump.sh | gzip -6 >prod-db.sql.gz.part
rm -f count.sh dump.sh
gzip -t prod-db.sql.gz.part || die "dump kharab"
N=$(zcat prod-db.sql.gz.part | grep -c '^CREATE TABLE' || true)
(( N > 20 )) || die "dump me sirf $N tables — gadbad"
zcat prod-db.sql.gz.part | tail -1 | grep -q 'Dump completed' || die "dump adhoora hai"
mv prod-db.sql.gz.part prod-db.sql.gz; chmod 600 prod-db.sql.gz
say "   dump: $(du -h prod-db.sql.gz | cut -f1), $N tables"

# --- 3. storage (photos, prescriptions) ----------------------------------------
say "4/6 storage copy (photos/banners/prescriptions; backups+logs nahi)"
# shellcheck disable=SC2088  # ~ remote shell par expand hota hai
R "test -d ~/$SH_STORAGE" || die "~/$SH_STORAGE nahi mila"
DEL=(); (( REPLACE )) && DEL=(--delete)   # replace: shared me hata photo yahan bhi hate (backups/logs surakshit)
rsync -a --info=stats1 "${DEL[@]}" -e "${SSH[*]}" \
  --exclude 'backups/' --exclude 'logs/' --exclude 'tmp/' \
  "$SH_USER@$SH_HOST:$SH_STORAGE/" "$P/storage/"
chown -R 1000:1000 "$P/storage"
say "   storage: $(du -sh "$P/storage" | cut -f1), $(find "$P/storage" -type f | wc -l) files"

# --- 4. app.env / web.env -----------------------------------------------------
say "5/6 VPS ke app.env + web.env"
for f in app.env web.env; do [[ -s $P/$f ]] && grep -qv '^#' "$P/$f" && cp -p "$P/$f" "$P/$f.bak-$(date +%Y%m%d-%H%M%S)"; done
python3 envtool.py appenv api.env.shared >"$P/app.env"
{ python3 envtool.py webenv web.env.shared | grep -v '^EDGE_SECRET='; echo "EDGE_SECRET='$API_EDGE'"; } >"$P/web.env"
chmod 600 "$P/app.env" "$P/web.env"
say "   app.env: $(grep -vc '^#' "$P/app.env") keys · web.env: $(grep -vc '^#' "$P/web.env") keys"

# --- 5. VPS DB me import --------------------------------------------------------
say "6/6 VPS database me import"
cd "$P"
T=$(docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=\"$MARIADB_DATABASE\""')
if (( T > 0 )); then
  (( REPLACE )) || die "VPS ka fatanpurbazaar DB khaali nahi ($T tables) — kuch overwrite nahi kiya. Taaza copy ke liye: bash $0 --replace"
  PRE=$("/srv/_infra/bin/vps-backup" fatanpurbazaar | tail -1)
  say "   purane VPS DB ka backup: $PRE"
  say "   api/worker/web band (DB chalta rahega)"
  docker compose --profile app stop api worker web
  docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -e "DROP DATABASE \`$MARIADB_DATABASE\`; CREATE DATABASE \`$MARIADB_DATABASE\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"'
  say "   VPS DB khaali kiya (user + permission waise hi)"
  trap 'warn "BEECH ME RUK GAYA. Wapas purana VPS data:  vps-restore fatanpurbazaar $PRE  phir  cd /srv/fatanpurbazaar && docker compose --profile app up -d"' ERR
fi
# MySQL 8 / MariaDB 11 ke collations MariaDB 10.11 nahi samajhta → unicode_ci (schema ka asli collation)
# DEFINER hatao: shared hosting ka DB user yahan nahi hai
zcat "$W/prod-db.sql.gz" \
  | sed -E -e 's/utf8mb4_0900_ai_ci/utf8mb4_unicode_ci/g' -e 's/utf8mb4_uca1400_ai_ci/utf8mb4_unicode_ci/g' \
        -e 's/DEFINER=`[^`]+`@`[^`]+`//g' \
  | docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot "$MARIADB_DATABASE"'
docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -N -B "$MARIADB_DATABASE" -e "
SELECT \"tables\",COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()
UNION ALL SELECT \"products\",COUNT(*) FROM products UNION ALL SELECT \"product_images\",COUNT(*) FROM product_images
UNION ALL SELECT \"categories\",COUNT(*) FROM categories UNION ALL SELECT \"users\",COUNT(*) FROM users
UNION ALL SELECT \"orders\",COUNT(*) FROM orders UNION ALL SELECT \"villages\",COUNT(*) FROM villages
UNION ALL SELECT \"settings\",COUNT(*) FROM settings UNION ALL SELECT \"jobs_pending\",COUNT(*) FROM jobs WHERE done_at IS NULL AND failed_at IS NULL"' >"$W/counts.vps.txt"
"/srv/_infra/bin/vps-backup" fatanpurbazaar >/dev/null && say "   import ke baad VPS backup le liya"
if (( REPLACE )); then
  say "   app wapas chalu (wahi version)"
  docker compose --profile app up -d
  for i in $(seq 1 30); do
    curl -sf -m3 "http://127.0.0.1:$(grep -E '^API_PORT=' .env | cut -d= -f2)/v1/health" >/dev/null && break; sleep 2
  done
  curl -sf -m3 "http://127.0.0.1:$(grep -E '^API_PORT=' .env | cut -d= -f2)/v1/health" >/dev/null \
    && say "   API health ✅" || warn "API health nahi mila — 'vps-status' aur 'docker logs fatanpurbazaar-api-1 --tail 30' bhejiye"
fi

# --- report ----------------------------------------------------------------------
echo
echo "================ MILAN (shared vs VPS) ================"
printf '%-16s %10s %10s\n' "" "SHARED" "VPS"
ok=1
while read -r k v; do
  [[ $k == mysql || -z $k ]] && continue
  vv=$(awk -v k="$k" '$1==k{print $2}' "$W/counts.vps.txt")
  mark=✅; [[ $v == "$vv" ]] || { mark=❌; ok=0; }
  printf '%-16s %10s %10s  %s\n' "$k" "$v" "$vv" "$mark"
done <"$W/counts.shared.txt"
echo "shared DB server: $(grep -m1 '^mysql' "$W/counts.shared.txt" || echo '?')"
echo "========================================================"
(( ok )) && say "DATA COPY POORI — sab ginti barabar" || warn "kuch ginti alag hai — upar ❌ dekho, mujhe bhejo"
echo "(Shared hosting par kuch nahi badla. Secrets sirf $P/app.env, web.env aur $W me — sab chmod 600.)"
