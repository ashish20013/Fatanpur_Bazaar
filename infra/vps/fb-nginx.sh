#!/usr/bin/env bash
# =============================================================================
# Fatanpur Bazaar — Nginx (shared reverse proxy) + Let's Encrypt SSL
#
#   bash fb-nginx.sh setup   → certbot install + HTTP config + andar se test
#                              (DNS abhi purane server par ho to bahar KUCH nahi badalta)
#   bash fb-nginx.sh check   → DNS ab VPS par aaya ya nahi (sirf dekhta hai)
#   bash fb-nginx.sh cert    → DNS VPS par ho tabhi: SSL certificate + HTTPS config
#
# Kya chhoota hai: sirf /etc/nginx/{sites-available,sites-enabled}/fatanpurbazaar*,
#   /etc/nginx/snippets/fatanpurbazaar-*.conf, /etc/nginx/conf.d/05-websocket-map.conf,
#   /etc/nginx/sites-*/00-catch-all-tls (443 par anjaan domain → connection band).
# Har badlav se pehle purani files /root/nginx-backup-<time>.tgz me; `nginx -t` fail → wapas.
# Containers, database, apps ko ye script haath nahi lagata.
# =============================================================================
set -euo pipefail

APEX=fatanpurbazaar.com
WWW=www.fatanpurbazaar.com
API=api.fatanpurbazaar.com
WEB_UP=127.0.0.1:3101
API_UP=127.0.0.1:3102
V4=200.141.9.34
V6=2a02:4780:63:544a::1
ACME=/var/www/acme
LE=/etc/letsencrypt/live/$APEX
SA=/etc/nginx/sites-available
SE=/etc/nginx/sites-enabled
SN=/etc/nginx/snippets

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

backup_nginx() {
  local f=/root/nginx-backup-$(date +%Y%m%d-%H%M%S).tgz
  tar czf "$f" -C /etc nginx
  say "purani nginx config ka backup: $f"
  BK=$f
}
apply_or_rollback() {
  if nginx -t 2>/tmp/nginx-t.log; then
    systemctl reload nginx
    sleep 2   # purane workers ko nayi config par aane do (warna test galat fail)
    say "nginx -t OK → reload ho gaya"
  else
    cat /tmp/nginx-t.log
    warn "config me galti — purani config wapas"
    rm -rf /etc/nginx && tar xzf "$BK" -C /etc && nginx -t && systemctl reload nginx
    die "kuch nahi badla. Upar ka error mujhe bhejiye."
  fi
}

write_common() {
  # Websocket ke liye (Socket.IO). Sirf ek variable — kisi dusre site par asar nahi.
  cat >/etc/nginx/conf.d/05-websocket-map.conf <<'EOF'
map $http_upgrade $connection_upgrade { default upgrade; '' close; }
EOF
  # ⚠️ X-Forwarded-For OVERWRITE (append nahi): grahak apna IP khud nahi likh sakta.
  #    App ek hi proxy maanta hai (TRUST_PROXY=1, EDGE_TRUSTED_HOPS=1) — wo hum hain.
  #    x-fb-edge / x-fb-client-ip bahar se aaye to mita do (ye sirf website→API ke andar ka).
  cat >$SN/fatanpurbazaar-proxy.conf <<'EOF'
proxy_http_version 1.1;
proxy_set_header Host              $host;
proxy_set_header X-Real-IP         $remote_addr;
proxy_set_header X-Forwarded-For   $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host  $host;
proxy_set_header x-fb-edge         "";
proxy_set_header x-fb-client-ip    "";
proxy_set_header Upgrade           $http_upgrade;
proxy_set_header Connection        $connection_upgrade;
proxy_connect_timeout 5s;
EOF
  # gzip: app khud compress kare to nginx dobara nahi karta (Content-Encoding dekh kar)
  cat >$SN/fatanpurbazaar-gzip.conf <<'EOF'
gzip_proxied any;
gzip_vary on;
gzip_comp_level 5;
gzip_min_length 512;
gzip_types text/plain text/css text/xml application/json application/javascript application/xml application/manifest+json image/svg+xml;
EOF
  # TLS (sirf in server blocks me include — global nginx.conf nahi chhoota)
  cat >$SN/fatanpurbazaar-tls.conf <<EOF
ssl_certificate     $LE/fullchain.pem;
ssl_certificate_key $LE/privkey.pem;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:FBSSL:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
ssl_stapling off;
EOF
  install -d -m 755 $ACME
}

# ---------- HTTP-only (certificate milne se pehle) ----------
write_http() {
  cat >$SA/fatanpurbazaar <<EOF
# fatanpurbazaar — HTTP (SSL se pehle). 'fb-nginx.sh cert' ise HTTPS wale se badal dega.
server {
    listen 80; listen [::]:80;
    server_name $APEX;
    client_max_body_size 2m;
    include $SN/fatanpurbazaar-gzip.conf;
    location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
    location / { proxy_pass http://$WEB_UP; include $SN/fatanpurbazaar-proxy.conf; }
}
server {
    listen 80; listen [::]:80;
    server_name $WWW;
    location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
    location / { return 301 http://$APEX\$request_uri; }
}
server {
    listen 80; listen [::]:80;
    server_name $API;
    client_max_body_size 10m;
    include $SN/fatanpurbazaar-gzip.conf;
    location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
    location /socket {
        proxy_pass http://$API_UP; include $SN/fatanpurbazaar-proxy.conf;
        proxy_buffering off; proxy_read_timeout 3600s; proxy_send_timeout 3600s;
    }
    location / { proxy_pass http://$API_UP; include $SN/fatanpurbazaar-proxy.conf; }
}
EOF
  ln -sfn $SA/fatanpurbazaar $SE/fatanpurbazaar
}

# ---------- HTTPS (certificate ke baad) ----------
write_https() {
  cat >$SA/fatanpurbazaar <<EOF
# fatanpurbazaar — HTTPS. Certificate: $LE (certbot.timer apne aap renew karta hai)
# Security headers (HSTS, CSP, X-Frame…) app khud bhejta hai — yahan dobara nahi.
server {
    listen 80; listen [::]:80;
    server_name $APEX $WWW $API;
    location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $WWW;
    include $SN/fatanpurbazaar-tls.conf;
    return 301 https://$APEX\$request_uri;
}
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $APEX;
    include $SN/fatanpurbazaar-tls.conf;
    include $SN/fatanpurbazaar-gzip.conf;
    client_max_body_size 2m;
    location / { proxy_pass http://$WEB_UP; include $SN/fatanpurbazaar-proxy.conf; }
}
server {
    listen 443 ssl; listen [::]:443 ssl; http2 on;
    server_name $API;
    include $SN/fatanpurbazaar-tls.conf;
    include $SN/fatanpurbazaar-gzip.conf;
    client_max_body_size 10m;
    location /socket {
        proxy_pass http://$API_UP; include $SN/fatanpurbazaar-proxy.conf;
        proxy_buffering off; proxy_read_timeout 3600s; proxy_send_timeout 3600s;
    }
    location / { proxy_pass http://$API_UP; include $SN/fatanpurbazaar-proxy.conf; }
}
EOF
  # 443 par anjaan naam/IP se aaye → TLS handshake hi mana (kisi site ka cert leak nahi)
  cat >$SA/00-catch-all-tls <<'EOF'
server {
    listen 443 ssl default_server; listen [::]:443 ssl default_server;
    server_name _;
    ssl_reject_handshake on;
}
EOF
  ln -sfn $SA/00-catch-all-tls $SE/00-catch-all-tls
  ln -sfn $SA/fatanpurbazaar $SE/fatanpurbazaar
}

# ---------- andar se test (Host header ke saath, 127.0.0.1) ----------
local_tests() {
  local s=${1:-http} ok=1 c
  say "andar se test ($s)"
  t() { # naam  url  host  ummeed  [scheme]
    if [[ ${5:-$s} == https ]]; then
      c=$(curl --noproxy '*' -sk -o /dev/null -m15 -w '%{http_code}' --resolve "$3:443:127.0.0.1" "https://$3$2" || true)
    else
      c=$(curl --noproxy '*' -s -o /dev/null -m15 -w '%{http_code}' -H "Host: $3" "http://127.0.0.1$2" || true)
    fi
    if [[ " $4 " == *" $c "* ]]; then printf '   ✅ %-28s %s\n' "$1" "$c"; else printf '   ❌ %-28s %s (ummeed: %s)\n' "$1" "$c" "$4"; ok=0; fi
  }
  if [[ $s == https ]]; then
    t "website home"        /             $APEX 200
    t "website /kirana"     /kirana       $APEX 200
    t "www → apex"          /             $WWW  301
    t "API health"          /v1/health    $API  200
    t "socket handshake"    "/socket/?EIO=4&transport=polling" $API "200 400"
    t "http → https"        /             $APEX 301 http
  else
    t "website home"        /             $APEX 200
    t "website /kirana"     /kirana       $APEX 200
    t "www → apex"          /             $WWW  301
    t "API health"          /v1/health    $API  200
    t "socket handshake"    "/socket/?EIO=4&transport=polling" $API "200 400"
    local f; f=$(cd /srv/fatanpurbazaar/storage/uploads 2>/dev/null && find . -name '*.webp' | head -1 | sed 's#^\./##')
    [[ -n $f ]] && t "product photo"     "/uploads/$f" $API 200
    t "anjaan domain (444)" /             example.com 000
  fi
  [[ $ok == 1 ]] && say "saare test pass" || warn "kuch test fail — output mujhe bhejiye"
}

# ---------- DNS jaanch ----------
dns_ok() {
  command -v dig >/dev/null || apt-get install -y -qq bind9-dnsutils >/dev/null
  local all=1 h a aaaa ns
  ns=$(dig +short NS $APEX @8.8.8.8 | head -1)
  say "DNS (authoritative: ${ns:-?}  aur Google 8.8.8.8)"
  for h in $APEX $WWW $API; do
    for srv in "$ns" 8.8.8.8 1.1.1.1; do
      [[ -z $srv ]] && continue
      a=$(dig +short A $h @$srv | grep -E '^[0-9.]+$' | sort -u | tr '\n' ' ')
      aaaa=$(dig +short AAAA $h @$srv | grep ':' | sort -u | tr '\n' ' ')
      if [[ ${a% } == "$V4" && ( -z $aaaa || ${aaaa% } == "$V6" ) ]]; then
        printf '   ✅ %-26s @%-24s A=%s AAAA=%s\n' $h $srv "${a:-–}" "${aaaa:-–}"
      else
        printf '   ❌ %-26s @%-24s A=%s AAAA=%s\n' $h $srv "${a:-–}" "${aaaa:-–}"; all=0
      fi
    done
  done
  [[ $all == 1 ]]
}

case "${1:-}" in
  setup)
    say "1/3 certbot install"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot >/dev/null
    certbot --version
    say "2/3 nginx config"
    backup_nginx
    write_common
    if [[ -f $LE/fullchain.pem ]]; then write_https; else write_http; fi
    apply_or_rollback
    say "3/3"
    if [[ -f $LE/fullchain.pem ]]; then local_tests https; else local_tests http; fi
    echo
    say "HO GAYA. Domain abhi jahan hai wahin hai — bahar kuch nahi badla."
    ;;
  check)
    if dns_ok; then say "DNS VPS par aa gaya ✅  Ab chalao: bash /root/fb-nginx.sh cert"
    else warn "Abhi DNS poora VPS par nahi aaya (❌ wali lines). 5–10 min baad dobara: bash /root/fb-nginx.sh check"; fi
    ;;
  cert)
    dns_ok || die "DNS abhi VPS par nahi — certificate nahi le sakte. 'check' se dekhte rahiye."
    say "Let's Encrypt se bahar ki taraf se raasta jaanch (HTTP-01)"
    tok=fb-$(openssl rand -hex 8); install -d $ACME/.well-known/acme-challenge
    echo "$tok" >$ACME/.well-known/acme-challenge/$tok
    for h in $APEX $WWW $API; do
      r=$(curl -s -m10 --resolve "$h:80:$V4" "http://$h/.well-known/acme-challenge/$tok" || true)
      r6=$(curl -s -m10 -g --resolve "$h:80:[$V6]" "http://$h/.well-known/acme-challenge/$tok" || true)
      [[ $r == "$tok" ]] && echo "   ✅ $h (IPv4)" || { rm -f $ACME/.well-known/acme-challenge/$tok; die "$h par challenge file nahi mili (IPv4)"; }
      [[ $r6 == "$tok" ]] && echo "   ✅ $h (IPv6)" || warn "$h IPv6 se nahi mila — DNS me AAAA ho to hata dijiye"
    done
    rm -f $ACME/.well-known/acme-challenge/$tok
    say "certificate le raha hoon (Let's Encrypt ki terms maan kar; email nahi diya jaata)"
    certbot certonly --webroot -w $ACME --cert-name $APEX -d $APEX -d $WWW -d $API \
      --agree-tos --register-unsafely-without-email --non-interactive \
      --deploy-hook "systemctl reload nginx"
    backup_nginx
    write_https
    apply_or_rollback
    local_tests https
    systemctl is-active certbot.timer >/dev/null && say "auto-renew: certbot.timer chalu ✅" || warn "certbot.timer band hai"
    certbot renew --dry-run -q && say "renew dry-run ✅" || warn "renew dry-run fail"
    echo; say "HTTPS chalu. https://$APEX  ·  https://$API/v1/health"
    ;;
  *) echo "use: bash $0 setup | check | cert"; exit 1 ;;
esac
