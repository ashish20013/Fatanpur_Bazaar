#!/usr/bin/env bash
# =============================================================================
# vps-drill <project> — RESTORE DRILL: kya backup sach me wapas chadhta hai?
#
#   1. Aakhri raat wala DB backup (VPS) lo
#   2. Google Drive se usi file ki encrypted copy utaaro, kholo, VPS wali se milao
#   3. Ek ALAG, khaali, bina network wala MariaDB container banao (live DB ko haath nahi)
#   4. Backup usme restore karo → tables + zaroori ginti live DB se milao
#   5. Temporary container hatao
# Live website/API/DB par koi asar nahi. ~1–2 minute.
# =============================================================================
set -euo pipefail
P=${1:-fatanpurbazaar}
PDIR=/srv/$P
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"
[[ -f $PDIR/compose.yaml ]] || die "$PDIR nahi mila"

W=$(mktemp -d /root/drill.XXXX); C=drill-$P-$$
cleanup() { docker rm -f "$C" >/dev/null 2>&1 || true; rm -rf "$W"; }
trap cleanup EXIT

F=$(ls -1t "$PDIR"/backups/db/*.sql.gz 2>/dev/null | head -1) || true
[[ -n $F ]] || die "$P ka koi DB backup nahi mila"
say "1/4 backup: $(basename "$F") ($(du -h "$F" | cut -f1), $(( ($(date +%s) - $(stat -c %Y "$F"))/3600 )) ghante purana)"
gzip -t "$F" || die "backup file kharab (gzip)"

if command -v rclone >/dev/null && rclone listremotes 2>/dev/null | grep -x 'gcrypt:' >/dev/null; then
  say "2/4 Google Drive wali copy utaar kar khol raha hoon"
  if rclone copyto "gcrypt:$P/db/$(basename "$F")" "$W/drive.gz" 2>/dev/null; then
    [[ $(sha256sum <"$W/drive.gz") == "$(sha256sum <"$F")" ]] && echo "   ✅ Drive copy khuli aur bilkul same hai" || die "Drive copy alag hai!"
  else
    warn "ye file Drive par abhi nahi (raat 02:15 IST ke upload ke baad aayegi) — VPS wali se drill"
  fi
else
  warn "Drive backup set nahi — sirf VPS wali file se drill"
fi

say "3/4 alag temporary DB (network nahi) me restore"
RP=$(openssl rand -hex 16)
docker run -d --name "$C" --network none -e MARIADB_ROOT_PASSWORD="$RP" mariadb:10.11 >/dev/null
# Pehli baar MariaDB ek temporary server se setup karta hai, phir asli server chalata hai —
# "Ready for start up" ke BAAD wala server hi asli hai. Usse pehle restore = adhoora.
ready() { docker logs "$C" 2>&1 | grep -q 'Ready for start up' \
          && docker exec -e MYSQL_PWD="$RP" "$C" mariadb-admin -uroot --silent ping >/dev/null 2>&1; }
for _ in $(seq 1 60); do ready && break; sleep 2; done
ready || { docker logs "$C" 2>&1 | tail -5; die "temporary DB start nahi hua"; }
T0=$(date +%s)
zcat "$F" | docker exec -i -e MYSQL_PWD="$RP" "$C" mariadb -uroot
echo "   restore $(( $(date +%s) - T0 )) second me"

say "4/4 milan (restore vs live)"
DBN=$(grep -E '^DB_NAME=' "$PDIR/.env" | cut -d= -f2-)
LP=$(grep -E '^DB_ROOT_PASSWORD=' "$PDIR/.env" | cut -d= -f2-)
q() { docker exec -e MYSQL_PWD="$2" "$1" mariadb -uroot -N -B "$DBN" -e "$3" 2>/dev/null; }
rt=$(q "$C" "$RP" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()")
lt=$(q "$P-db-1" "$LP" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()")
printf '   %-16s %10s %10s\n' "" RESTORE LIVE
printf '   %-16s %10s %10s  %s\n' tables "$rt" "$lt" "$([[ $rt == "$lt" && $rt -gt 0 ]] && echo ✅ || echo ❌)"
ok=1; [[ $rt == "$lt" && $rt -gt 0 ]] || ok=0
for t in products product_images categories users orders villages settings; do
  r=$(q "$C" "$RP" "SELECT COUNT(*) FROM \`$t\`") || r=-
  l=$(q "$P-db-1" "$LP" "SELECT COUNT(*) FROM \`$t\`") || l=-
  [[ $r == - && $l == - ]] && continue
  m=✅; [[ $r == "$l" ]] || m="ℹ️  (backup ke baad badla)"
  [[ $r == - || $r == 0 && $l != 0 ]] && { m=❌; ok=0; }
  printf '   %-16s %10s %10s  %s\n' "$t" "$r" "$l" "$m"
done
echo
(( ok )) && say "RESTORE DRILL PASS ✅ — $P ka backup sach me wapas chadh jaata hai" || die "RESTORE DRILL FAIL — output bhejiye"
echo "$(date -Is) DRILL $P $(basename "$F") pass" >>"$PDIR/releases.log"
