#!/usr/bin/env bash
# =============================================================================
# vps-offsite — roz ka backup VPS ke BAHAR (Google Drive), encrypted
#
#   bash vps-offsite.sh install   → rclone + ye tool /usr/local/bin/vps-offsite me + roz 02:15 IST timer
#   vps-offsite setup             → Google se ek baar "Allow" (SSH tunnel chahiye, neeche dekho) + encryption key
#   vps-offsite run               → saare projects ke /srv/<p>/backups → Drive (sirf naye files), 30 din se purane Drive se hatao
#   vps-offsite verify            → Drive se aakhri DB backup wapas download karke milao (restore test)
#   vps-offsite status            → Drive par kya hai, kitna
#   vps-offsite show-key          → encryption key dikhao (sirf apne paas likhne ke liye — kisi ko mat bhejo)
#
# Suraksha:
#   - Google permission sirf "drive.file": rclone sirf apni banayi files dekh sakta hai, aapki baaki Drive NAHI
#   - Har file VPS par hi encrypt hoti hai (rclone crypt) — Drive/Google ko andar ka data nahi dikhta
#     (database me grahakon ke phone number hain)
#   - Key: /root/OFFSITE-BACKUP-KEY.txt (600). VPS gaya aur key nahi likhi = Drive ka backup bekaar.
# =============================================================================
set -euo pipefail

ROOT=${VPS_ROOT:-/srv}
KEYFILE=${OFFSITE_KEYFILE:-/root/OFFSITE-BACKUP-KEY.txt}
BASE=${OFFSITE_BASE:-gdrive:vps-backups-$(hostname -s)}   # test me override hota hai
KEEP_DAYS=${OFFSITE_KEEP_DAYS:-30}
REMOTE=gcrypt
B64_SCOPE=eyJzY29wZSI6ImRyaXZlLmZpbGUifQ                    # {"scope":"drive.file"}

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

# ⚠️ pipefail + grep -q: grep jaldi band ho to rclone ko SIGPIPE → galat "nahi hai". Pehle poora output lo.
have_remote() { local r; r=$(rclone listremotes 2>/dev/null) || return 1; grep -qx "$1:" <<<"$r"; }

cmd_install() {
  command -v rclone >/dev/null || { say "rclone install (Ubuntu apt)"; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq rclone >/dev/null; }
  rclone version | head -1
  install -d -m 755 "$ROOT/_infra/bin"
  install -m 755 "$(readlink -f "$0")" "$ROOT/_infra/bin/vps-offsite"
  ln -sfn "$ROOT/_infra/bin/vps-offsite" /usr/local/bin/vps-offsite
  cat >/etc/systemd/system/vps-offsite.service <<UNIT
[Unit]
Description=VPS backups → Google Drive (encrypted)
After=network-online.target vps-backup.service
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$ROOT/_infra/bin/vps-offsite run
Nice=10
IOSchedulingClass=idle
UNIT
  cat >/etc/systemd/system/vps-offsite.timer <<'UNIT'
[Unit]
Description=Roz 02:15 IST backup Google Drive par

[Timer]
OnCalendar=*-*-* 02:15:00 Asia/Kolkata
Persistent=true
RandomizedDelaySec=10m

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  say "install ho gaya: vps-offsite (timer abhi band — 'vps-offsite setup' ke baad chalu hoga)"
}

cmd_setup() {
  command -v rclone >/dev/null || die "pehle: bash vps-offsite.sh install"
  if ! have_remote gdrive; then
    [[ $(ss -ltn 2>/dev/null) == *127.0.0.1:53682* ]] && die "port 53682 pehle se busy — purana 'rclone authorize' band karo (Ctrl+C) aur dobara chalao"
    say "Google se permission (sirf rclone ki apni files — 'drive.file')"
    echo "   1. Neeche ek link aayega: http://127.0.0.1:53682/auth?state=…"
    echo "   2. Use apne COMPUTER ke browser me kholiye (SSH tunnel ki wajah se khulega)"
    echo "   3. Google account chuniye → Allow"
    echo "   4. Browser me 'Success' aate hi yahan apne aap aage badhega"
    echo
    local out tok
    out=$(rclone authorize drive "$B64_SCOPE" --auth-no-open-browser 2>&1 | tee /dev/stderr) || die "Google permission nahi mili"
    tok=$(printf '%s\n' "$out" | sed -n '/--->/,/<---/p' | sed '1d;$d' | tr -d '\r' | tr -d '\n')
    [[ $tok == \{*access_token* ]] || die "token nahi mila — dobara 'vps-offsite setup'"
    rclone config create gdrive drive scope drive.file token "$tok" --non-interactive >/dev/null
    chmod 600 /root/.config/rclone/rclone.conf
    say "Google Drive juda ✅ (token: /root/.config/rclone/rclone.conf, 600)"
  else
    say "Google Drive pehle se juda hai"
  fi

  if ! have_remote $REMOTE; then
    if [[ ! -s $KEYFILE ]]; then
      umask 077
      { echo "# VPS offsite backup encryption key — $(hostname -s) — $(date -I)"
        echo "# Ise kisi safe jagah likh lo (password manager / kagaz). Iske bina Drive ka backup nahi khulega."
        echo "PASSWORD=$(openssl rand -hex 24)"
        echo "SALT=$(openssl rand -hex 24)"; } >"$KEYFILE"
    fi
    local p s
    p=$(sed -n 's/^PASSWORD=//p' "$KEYFILE"); s=$(sed -n 's/^SALT=//p' "$KEYFILE")
    [[ -n $p && -n $s ]] || die "$KEYFILE kharab hai"
    rclone config create $REMOTE crypt remote "$BASE" filename_encryption off directory_name_encryption false \
      password "$(rclone obscure "$p")" password2 "$(rclone obscure "$s")" --non-interactive >/dev/null
    chmod 600 /root/.config/rclone/rclone.conf
    say "Encryption chalu ✅ (key: $KEYFILE)"
  fi

  say "pehla upload"
  cmd_run
  cmd_verify
  systemctl enable --now vps-offsite.timer >/dev/null 2>&1 || true
  systemctl is-enabled vps-offsite.timer >/dev/null 2>&1 && say "roz 02:15 IST apne aap ✅  (next: $(systemctl list-timers vps-offsite.timer --no-legend 2>/dev/null | awk '{print $1, $2, $3}'))"
  echo
  warn "AB ZAROORI: 'vps-offsite show-key' chalakar key apne paas likh lijiye. Ise chat me mat bhejiye."
}

cmd_run() {
  have_remote $REMOTE || die "pehle: vps-offsite setup"
  local rc=0 d p
  for d in "$ROOT"/*/backups; do
    [[ -d $d ]] || continue
    p=$(basename "$(dirname "$d")")
    [[ $p == _* ]] && continue
    say "$p: upload ($(find "$d" -type f | wc -l) files local)"
    rclone copy "$d" "$REMOTE:$p" --exclude '*.part' --exclude '*.tmp' --transfers 2 --retries 5 --low-level-retries 10 --stats-one-line --stats 0 \
      || { warn "$p upload fail"; rc=1; continue; }
    rclone delete "$REMOTE:$p" --min-age "${KEEP_DAYS}d" 2>/dev/null || true
  done
  date -Is >/var/lib/vps-offsite.last 2>/dev/null || true
  (( rc == 0 )) && say "upload poora ✅" || die "kuch upload fail — 'journalctl -u vps-offsite -n 50' bhejiye"
}

cmd_verify() {
  have_remote $REMOTE || die "pehle: vps-offsite setup"
  local ok=1 d p f rel tmp
  tmp=$(mktemp -d)
  for d in "$ROOT"/*/backups/db; do
    [[ -d $d ]] || continue
    p=$(basename "$(dirname "$(dirname "$d")")")
    f=$(ls -1t "$d"/*.sql.gz 2>/dev/null | head -1) || true
    [[ -n $f ]] || { warn "$p: local DB backup hi nahi"; continue; }
    rel=db/$(basename "$f")
    if rclone copyto "$REMOTE:$p/$rel" "$tmp/x.gz" 2>/dev/null \
       && [[ $(sha256sum <"$tmp/x.gz") == "$(sha256sum <"$f")" ]] && gzip -t "$tmp/x.gz"; then
      printf '   ✅ %-18s %s (%s) Drive se wapas aaya, bilkul same\n' "$p" "$(basename "$f")" "$(du -h "$f" | cut -f1)"
    else
      printf '   ❌ %-18s %s Drive par nahi / alag\n' "$p" "$(basename "$f")"; ok=0
    fi
  done
  rm -rf "$tmp"
  (( ok )) && say "restore test pass ✅" || die "restore test fail"
}

cmd_status() {
  have_remote $REMOTE || die "pehle: vps-offsite setup"
  say "Drive par ($BASE, encrypted):"
  rclone size $REMOTE: 2>/dev/null | sed 's/^/   /'
  local d p
  for d in "$ROOT"/*/backups; do
    p=$(basename "$(dirname "$d")"); [[ $p == _* ]] && continue
    printf '   %-18s %s files, aakhri: %s\n' "$p" "$(rclone lsf -R --files-only "$REMOTE:$p" 2>/dev/null | wc -l)" \
      "$(rclone lsf -R --files-only "$REMOTE:$p/db" 2>/dev/null | sort | tail -1)"
  done
  echo "   aakhri run: $(cat /var/lib/vps-offsite.last 2>/dev/null || echo '—')"
  systemctl list-timers vps-offsite.timer --no-legend 2>/dev/null | sed 's/^/   timer: /'
}

cmd_show_key() {
  [[ -s $KEYFILE ]] || die "key abhi bani nahi"
  warn "Ye key sirf apne paas likhiye (password manager ya kagaz). Chat/WhatsApp/email me KABHI mat bhejiye."
  echo; grep -E '^(PASSWORD|SALT)=' "$KEYFILE"; echo
}

case "${1:-}" in
  install) cmd_install ;;
  setup)   cmd_setup ;;
  run)     cmd_run ;;
  verify)  cmd_verify ;;
  status)  cmd_status ;;
  show-key) cmd_show_key ;;
  *) echo "use: vps-offsite install|setup|run|verify|status|show-key"; exit 1 ;;
esac
