#!/usr/bin/env bash
# =============================================================================
# vps-waf — ModSecurity + OWASP CRS, ek jagah se is Nginx ki SAARI sites par (har project, aage aane wale bhi)
#
#   bash vps-waf.sh install          package + niyam + chalu (sirf "dekho aur likho": koi grahak nahi rukta)
#   vps-waf status                   kaun si site kis mode me, RAM, aaj kitni baar niyam laga
#   vps-waf report [din]             kis site par kaun sa niyam kis raste par laga (galat pakad dhoondhne ke liye)
#   vps-waf block <site>             is site par rokna shuru
#   vps-waf watch <site>             is site par wapas sirf likhna
#   vps-waf allow <site> <niyam-id> [raasta]   galat pakad: ye niyam is site (ya raste) par band
#   vps-waf off                      sab band (turant wapas purani haalat); vps-waf on se phir chalu
#
# Ek niyam pehle din se HAR site par rokta hai: Next.js/React ka command chalane wala hamla (CVE-2025-55182).
# Chhooti hai: /etc/nginx/waf/, /etc/nginx/conf.d/06-waf.conf, /etc/logrotate.d/vps-waf, /var/log/modsec/.
# Kisi site ki apni config, container ya database nahi. Har badlav se pehle backup; `nginx -t` fail → wapas.
# Log me request ka body, cookie ya login token nahi likha jaata.
# =============================================================================
set -euo pipefail

WAF=/etc/nginx/waf
HOOK=/etc/nginx/conf.d/06-waf.conf
LOGDIR=/var/log/modsec
LOG=$LOGDIR/audit.log
SELF=/srv/_infra/bin/vps-waf

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

# ----------------------------------------------------------------------------- badlav: backup → jaanch → reload
snapshot() { SNAP=$(mktemp /root/nginx-backup-waf-XXXXXX.tgz); tar czf "$SNAP" -C /etc nginx; }
reload_or_restore() {
  if nginx -t 2>/tmp/vps-waf.log; then
    systemctl reload nginx; sleep 2
  else
    cat /tmp/vps-waf.log
    rm -rf "$WAF" "$HOOK"; tar xzf "$SNAP" -C /etc
    nginx -t 2>/dev/null && systemctl reload nginx
    die "config me galti thi, purani wapas rakh di. Upar ka error bhej dein."
  fi
}
valid_site() { [[ ${1:-} =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "site ka naam do, jaise fatanpurbazaar.com"; }
known_sites() { nginx -T 2>/dev/null | grep -oP '^\s*(?!#).*\bserver_name\s+\K[^;]+' | tr -s ' \t' '\n' | grep -F . | sort -u; }

# ----------------------------------------------------------------------------- niyam
write_rules() {
  install -d -m 755 "$WAF"
  cp /etc/nginx/unicode.mapping "$WAF/unicode.mapping" 2>/dev/null || true

  cat >"$WAF/engine.conf" <<'EOF'
# DetectionOnly = likho, roko mat. Kisi ek site par rokna: vps-waf block <site>
SecRuleEngine DetectionOnly
SecRequestBodyAccess On
SecRequestBodyLimit 26214400
SecRequestBodyNoFilesLimit 1048576
SecRequestBodyLimitAction ProcessPartial
SecRequestBodyJsonDepthLimit 128
SecArgumentsLimit 2000
# Jawab nahi padha jaata: page dheema nahi hota aur memory bachti hai
SecResponseBodyAccess Off
SecPcreMatchLimit 100000
SecPcreMatchLimitRecursion 100000
SecTmpDir /tmp/
SecDataDir /tmp/
SecUnicodeMapFile unicode.mapping 20127

SecRule REQUEST_HEADERS:Content-Type "@rx ^application/json" "id:10001,phase:1,pass,nolog,t:none,t:lowercase,ctl:requestBodyProcessor=JSON"
SecRule REQUEST_HEADERS:Content-Type "@rx ^(?:application(?:/soap\+|/)|text/)xml" "id:10002,phase:1,pass,nolog,t:none,t:lowercase,ctl:requestBodyProcessor=XML"

# Kewal mel khaane wali request likhi jaati hai. Parts: A(samay, IP) H(niyam) — B/C/I (header, cookie, body) jaanbujh kar nahi.
SecAuditEngine RelevantOnly
SecAuditLogRelevantStatus "^$"
SecAuditLogParts AHZ
SecAuditLogType Serial
SecAuditLogFormat JSON
SecAuditLog /var/log/modsec/audit.log
EOF

  cat >"$WAF/rsc-shield.conf" <<'EOF'
# React/Next.js "Flight" hamla (CVE-2025-55182). Asli ilaaj naya version hai; ye beech ki deewar hai, har site par.
# Next-Action wali request me ye shabd kisi asli form se nahi aate, isliye yahan seedha roka jaata hai.
SecRule REQUEST_HEADERS:Next-Action|REQUEST_HEADERS:rsc-action-id "@rx ." "id:10100,phase:1,pass,nolog,t:none,setvar:tx.server_action=1,ctl:forceRequestBodyVariable=On"
SecRule TX:server_action "@eq 1" "id:10101,phase:2,pass,nolog,t:none,chain"
  SecRule REQUEST_BODY|ARGS|ARGS_NAMES "@rx (?i)__proto__|constructor\s*:\s*constructor|child_process|mainModule|process\s*\.\s*binding|_formData\s*\W+\s*get" "t:none,t:urlDecodeUni,t:jsDecode,setvar:tx.rsc_attack=1,ctl:ruleEngine=On"
SecRule TX:rsc_attack "@eq 1" "id:10102,phase:2,deny,status:403,log,auditlog,t:none,severity:2,msg:'React/Next.js command hamla roka',tag:'rsc-shield'"
EOF

  cat >"$WAF/crs-choices.conf" <<'EOF'
# Hamari API PUT/PATCH/DELETE bhi bolti hai; CRS ka default unhe hamla maanta hai.
SecAction "id:10200,phase:1,pass,nolog,t:none,setvar:'tx.allowed_methods=GET HEAD POST OPTIONS PUT PATCH DELETE'"
SecAction "id:10201,phase:1,pass,nolog,t:none,setvar:'tx.allowed_request_content_type=|application/x-www-form-urlencoded| |multipart/form-data| |application/json| |application/csp-report| |application/reports+json| |text/plain| |application/octet-stream| |image/webp| |image/jpeg| |image/png|'"
# Sakhti: 1 = kam galat pakad. Do badi ya ek gambhir pakad (5 ank) par hi rokta hai.
SecAction "id:10202,phase:1,pass,nolog,t:none,setvar:tx.paranoia_level=1,setvar:tx.executing_paranoia_level=1,setvar:tx.inbound_anomaly_score_threshold=5"
EOF

  # Har rokne wali site ki apni file: naam se dikh jaata hai, hatana = file hatana
  install -d -m 755 "$WAF/sites.d"; echo '# khaali rehne do (Include ko kam se kam ek file chahiye)' >"$WAF/sites.d/00-base.conf"
  [[ -f $WAF/exceptions.conf ]] || echo '# vps-waf allow isse likhta hai' >"$WAF/exceptions.conf"

  cat >"$WAF/main.conf" <<EOF
Include $WAF/engine.conf
Include $WAF/rsc-shield.conf
Include $WAF/sites.d/*.conf
Include /etc/modsecurity/crs/crs-setup.conf
Include $WAF/crs-choices.conf
Include $WAF/exceptions.conf
Include /usr/share/modsecurity-crs/rules/*.conf
EOF
}

write_hook() {
  cat >"$HOOK" <<EOF
# Is Nginx ki har site par (vps-waf). Band karna: vps-waf off
modsecurity on;
modsecurity_transaction_id "\$host|\$request_id";
modsecurity_rules_file $WAF/main.conf;
EOF
}

write_logging() {
  install -d -m 750 -o root -g adm "$LOGDIR"; [[ -f $LOG ]] || install -m 640 -o root -g adm /dev/null "$LOG"
  # copytruncate: ModSecurity log ko khula rakhta hai, naam badalne se purani file me likhta rehta
  cat >/etc/logrotate.d/vps-waf <<EOF
$LOG {
    daily
    maxsize 50M
    rotate 14
    missingok
    notifempty
    compress
    delaycompress
    copytruncate
    su root adm
}
EOF
}

# ----------------------------------------------------------------------------- padhna
read_log() { # din  → stdin par python ke liye JSON lines
  find "$LOGDIR" -name 'audit.log*' -mtime "-$1" -print0 | sort -z | xargs -0r zcat -f
}
summarise() { # din mode
  read_log "$1" | python3 -I -c '
import collections, datetime, json, sys
days, mode = int(sys.argv[1]), sys.argv[2]
since = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) - datetime.timedelta(days=days)
hits, sites, blocked, senders = collections.Counter(), collections.Counter(), collections.Counter(), collections.defaultdict(set)
note = {}
for line in sys.stdin:
    try:
        t = json.loads(line)["transaction"]
        when = datetime.datetime.strptime(t["time_stamp"], "%a %b %d %H:%M:%S %Y")
    except (ValueError, KeyError, TypeError):
        continue
    if when < since - datetime.timedelta(hours=14):
        continue
    site = t.get("unique_id", "?").split("|")[0]
    path = t.get("request", {}).get("uri", "?").split("?")[0]
    path = "/".join("*" if sum(c.isdigit() for c in p) > 2 or len(p) > 24 or p.isdigit() else p for p in path.split("/"))[:60]
    sites[site] += 1
    if t.get("response", {}).get("http_code") == 403:
        blocked[site] += 1
    for m in t.get("messages", []):
        rule = m.get("details", {}).get("ruleId", "?")
        if rule.startswith(("949", "959", "980")):
            continue
        hits[(site, rule, path)] += 1
        senders[(site, rule, path)].add(t.get("client_ip"))
        note[rule] = m.get("message", "")[:70]
if mode == "short":
    for s, n in sites.most_common():
        print(f"   {s:<34} pakad {n:<6} 403 {blocked[s]}")
    if not sites:
        print("   kuch nahi")
else:
    print(f"{chr(98)}aar   alag IP  site / niyam / raasta")
    for (s, r, p), n in hits.most_common(60):
        print(f"{n:<5} {len(senders[(s, r, p)]):<8} {s}  {r}  {p}\n                {note[r]}")
    print("\nEk hi raasta bahut se alag IP se = shaayad galat pakad:  vps-waf allow <site> <niyam> <raasta>")
' "$1" "$2"
}

# ----------------------------------------------------------------------------- kaam
site_rule_id() { printf '%d' $(( 11000 + 0x$(printf '%s' "$1" | md5sum | cut -c1-6) % 8000 )); }

case "${1:-}" in
  install)
    [[ $(nginx -v 2>&1) == *nginx/* ]] || die "Nginx nahi mila"
    nginx -t 2>/dev/null || die "Nginx ki abhi wali config hi galat hai, pehle wo theek karo"
    snapshot; say "purani Nginx config ka backup: $SNAP"
    say "package (Ubuntu ke apne)"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libnginx-mod-http-modsecurity modsecurity-crs python3 >/dev/null
    write_rules; write_logging; write_hook
    install -d -m 755 "$(dirname "$SELF")"
    [[ $(readlink -f "$0") == "$SELF" ]] || install -m 755 "$0" "$SELF"
    ln -sfn "$SELF" /usr/local/bin/vps-waf
    reload_or_restore
    say "chalu. Har site abhi sirf likhti hai; sirf Next.js wala hamla rukta hai."
    vps-waf status
    ;;
  status)
    [[ -f $HOOK ]] && echo "WAF: chalu" || { echo "WAF: band"; exit 0; }
    echo "Nginx ki RAM: $(ps -C nginx -o rss= | awk '{s+=$1} END {printf "%d MB (%d process)", s/1024, NR}')"
    while read -r s; do
      [[ -f $WAF/sites.d/$s.conf ]] && m="ROKTA HAI" || m="sirf likhta hai"
      printf '   %-34s %s\n' "$s" "$m"
    done < <(known_sites)
    echo "pichhla 1 din:"; summarise 1 short
    ;;
  report) d=${2:-7}; [[ $d =~ ^[0-9]+$ ]] || die "din number me do"; summarise "$d" full ;;
  block)
    valid_site "${2:-}"; known_sites | grep -qxF "$2" || die "$2 is Nginx par nahi hai"
    snapshot
    echo "SecRule REQUEST_HEADERS:Host \"@rx ^${2//./\\.}(?::[0-9]+)?\$\" \"id:$(site_rule_id "$2"),phase:1,pass,nolog,t:none,t:lowercase,ctl:ruleEngine=On\"" >"$WAF/sites.d/$2.conf"
    reload_or_restore; say "$2: ab rokta hai. Wapas: vps-waf watch $2"
    ;;
  watch) valid_site "${2:-}"; snapshot; rm -f "$WAF/sites.d/$2.conf"; reload_or_restore; say "$2: ab sirf likhta hai" ;;
  allow)
    valid_site "${2:-}"; [[ ${3:-} =~ ^9[0-9]{5}$ ]] || die "niyam ka number do (report me dikhta hai), jaise 942100"
    where=${4:-/}; [[ $where =~ ^/[A-Za-z0-9/_.-]*$ ]] || die "raasta / se shuru, bina * ke, jaise /v1/orders"
    snapshot
    id=$(( 20000 + $(grep -c '^SecRule REQUEST_HEADERS' "$WAF/exceptions.conf" || true) ))
    cat >>"$WAF/exceptions.conf" <<EOF
# $(date +%F) $2 $where
SecRule REQUEST_HEADERS:Host "@rx ^${2//./\\.}(?::[0-9]+)?\$" "id:$id,phase:1,pass,nolog,t:none,t:lowercase,chain"
  SecRule REQUEST_URI "@beginsWith $where" "t:none,ctl:ruleRemoveById=$3"
EOF
    reload_or_restore; say "niyam $3 ab $2$where par nahi lagega (baaki sab lagte hain)"
    ;;
  off) snapshot; rm -f "$HOOK"; reload_or_restore; say "WAF band. Phir chalu: vps-waf on" ;;
  on)  [[ -f $WAF/main.conf ]] || die "pehle install"; snapshot; write_hook; reload_or_restore; say "WAF chalu" ;;
  *) sed -n '3,14p' "$0"; exit 1 ;;
esac
