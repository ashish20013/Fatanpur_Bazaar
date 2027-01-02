#!/usr/bin/env bash
# Naya version LIVE par. Wahi tag jo staging par jaancha gaya.
#   bash live-naya.sh dekho     sirf jaanch, kuch nahi badalta
#   bash live-naya.sh chalao    backup → build → deploy → ginti milana → jaanch
#   bash live-naya.sh wapas     pichhle version par (jo is deploy se pehle live tha)
# Nahi badalta: product, daam, stock, order, OTP setting, staging, Shrigwal. Nayi category sab band rehti hain.
set -uo pipefail
P=fatanpurbazaar; D=/srv/$P; STG=/srv/fbstaging; LAST=$D/.pichhla-version
SITE=https://fatanpurbazaar.com; API=https://api.fatanpurbazaar.com
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
stop() { printf '\033[1;31mRUK GAYA: %s\033[0m\n' "$*"; exit 1; }
[[ $(id -u) -eq 0 ]] || stop "root se chalao"
val() { grep -E "^$2=" "$1" | tail -1 | cut -d= -f2-; }
TAG=$(val "$STG/.env" IMAGE_TAG); NOW=$(val "$D/.env" IMAGE_TAG)
OLD=$NOW; [[ ${1:-} == wapas ]] && OLD=$(cat "$LAST" 2>/dev/null)
sql() { docker exec -i "$P-db-1" sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot -N "$MARIADB_DATABASE"' <<<"$1"; }
count() {
  sql "SELECT 'user', COUNT(*) FROM users UNION ALL SELECT 'product', COUNT(*) FROM products UNION ALL SELECT 'chalu product', SUM(is_available=1) FROM products
       UNION ALL SELECT 'daam ka jod', SUM(price) FROM products UNION ALL SELECT 'stock ka jod', SUM(stock_qty) FROM products
       UNION ALL SELECT 'pata', COUNT(*) FROM addresses UNION ALL SELECT 'order', COUNT(*) FROM orders UNION ALL SELECT 'order ka jod', SUM(grand_total) FROM orders
       UNION ALL SELECT 'gaon', COUNT(*) FROM villages"
}
# Live ki apni category; naam code me likha ho to doosri dukan par galat nikalta hai.
category_slugs() { sql "SELECT slug FROM categories WHERE is_active=1 AND parent_id IS NULL AND slug IN (SELECT DISTINCT c.slug FROM categories c JOIN products p ON p.category_id=c.id AND p.is_available=1) ORDER BY sort_order"; }
code() { curl -sL -o /dev/null -m 20 -w '%{http_code}' "$1"; }

pages() {
  local bad=0 u c
  for u in / /cart /login /faq /robots.txt /sitemap.xml $(sed 's#^#/#' <<<"$CATS"); do
    c=$(code "$SITE$u"); [[ $c == 200 ]] || { warn "$u → $c"; bad=1; }
  done
  c=$(code "$API/v1/health"); [[ $c == 200 ]] || { warn "API → $c"; bad=1; }
  c=$(code "$API/v1/catalog/home"); [[ $c == 200 ]] || { warn "home data → $c"; bad=1; }
  return $bad
}

look() {
  CATS=$(category_slugs); [[ -n $CATS ]] || stop "live ki category nahi padh paaya"
  say "live abhi: $NOW   |   staging (jo live hoga): $TAG"
  [[ $TAG =~ ^sha-[0-9a-f]{7,}$ && $TAG != "$NOW" ]] || stop "staging par koi naya tag nahi mila"
  [[ $(docker inspect -f '{{.State.Health.Status}}' fbstaging-api-1 2>/dev/null) == healthy ]] || stop "staging ki API swasth nahi"
  docker image inspect "fatanpur-api:$OLD" "fatanpur-web:$OLD" >/dev/null 2>&1 || stop "wapas jaane wali image $OLD nahi mili"
  local free; free=$(df --output=avail -BG / | tail -1 | tr -dc 0-9); (( free >= 12 )) || stop "disk par sirf ${free} GB"
  say "disk ${free} GB khaali, staging swasth, wapas jaane ka version maujood"
  pages || stop "live ke kuch panne abhi hi theek nahi (upar dekho). Pehle bhej do."
  say "live ke panne abhi 200: home, cart, login aur $(wc -l <<<"$CATS") category"
  say "live app.env me jo naam nahi hain par staging me hain (sirf naam):"
  comm -13 <(grep -oE '^[A-Z_0-9]+' "$D/app.env" | sort -u) <(grep -oE '^[A-Z_0-9]+' "$STG/app.env" | sort -u) | grep -vE '^(TEST_LOGIN_|PLAY_REVIEW_)' | sed 's/^/     /'
  say "referral ka inaam abhi: ₹$(sql "SELECT value FROM settings WHERE \`key\`='referral_reward'")"
  say "atke order (pakka par rider nahi):"
  sql "SELECT order_number, status, placed_at FROM orders WHERE status IN ('CONFIRMED','PREPARING','READY_FOR_PICKUP') ORDER BY id" | sed 's/^/     /'
}

go() {
  look
  say "1/6 backup (database + photo)"; vps-backup "$P" --media || stop "backup nahi bana, kuch nahi badla"
  if ! grep -q '^SETTINGS_ENC_KEY=' "$D/app.env"; then
    cp -p "$D/app.env" "$D/app.env.$(date +%Y%m%d-%H%M%S).old"
    [[ -z $(tail -c1 "$D/app.env") ]] || echo >>"$D/app.env"
    echo "SETTINGS_ENC_KEY='$(openssl rand -hex 32)'" >>"$D/app.env"; say "2/6 panel ki chaabiyon ka naya taala (SETTINGS_ENC_KEY) bana"
  else say "2/6 SETTINGS_ENC_KEY pehle se hai"; fi
  say "3/6 build (5–10 minute, live chalta rahega)"; vps-build "$P" "${TAG#sha-}" || stop "build nahi bana, live waisa hi hai"
  local before after; before=$(count)
  echo "$NOW" >"$LAST"
  say "4/6 deploy (20–40 second website rukegi)"; vps-deploy "$P" "$TAG" || stop "deploy nahi hua. vps-deploy khud $NOW par laut jaata hai; upar dekho"
  say "5/6 ginti milana"; after=$(count)
  paste <(cut -f1,2 <<<"$before") <(cut -f2 <<<"$after") | awk -F'\t' '{printf "     %-16s pehle %-12s ab %s\n",$1,$2,$3}'
  local k
  for k in product 'daam ka jod' gaon; do
    [[ $(awk -F'\t' -v k="$k" '$1==k{print $2}' <<<"$before") == $(awk -F'\t' -v k="$k" '$1==k{print $2}' <<<"$after") ]] || { back; stop "$k badal gaya, purane version par laut aaye"; }
  done
  say "6/6 jaanch"; sleep 8
  pages || { sleep 20; pages || { back; stop "panne theek nahi khule, purane version par laut aaye"; }; }
  docker logs "$P-api-1" 2>&1 | grep -c '"level":"error"' | sed 's/^/     API me error: /'
  echo; say "THEEK HAI: live ab $TAG par. Wapas jaana ho to: bash $0 wapas"
}
back() { [[ $OLD =~ ^sha- ]] || stop "pichhla version likha nahi mila"; CATS=${CATS:-$(category_slugs)}; vps-rollback "$P" "$OLD"; sleep 15; pages && say "$OLD par wapas, panne 200"; }

case "${1:-}" in dekho) look ;; chalao) go ;; wapas) back ;; *) sed -n '2,7p' "$0"; exit 1 ;; esac
