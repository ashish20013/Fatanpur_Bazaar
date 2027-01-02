#!/usr/bin/env bash
# Google Play ke jaanch karne wale ka login (ek tay number + ek tay code, SMS nahi jaata) — LIVE par chalu hai ya nahi.
#   bash play-review.sh dekho     sirf jaanch, kuch nahi badalta
#   bash play-review.sh chalao    tareekh nikal gayi ya line khaali ho to theek karta hai, khata tayyar karta hai, login karke dekhta hai
#   bash play-review.sh chalao naya-code     upar wala hi, par code naya banata hai (tab Play Console me bhi badalna hoga)
# Badalta hai: sirf app.env ki PLAY_REVIEW_* line (purani file ki copy rakh kar). Number aur code pehle se hon to wahi rehte hain.
# Nahi badalta: baaki OTP setting, grahak, order, product. Ye khata ek aam grahak hai; staff ka darwaza isse nahi khulta.
set -uo pipefail
umask 077
D=/srv/fatanpurbazaar; E=$D/app.env; API=https://api.fatanpurbazaar.com/v1
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
stop() { printf '\033[1;31mRUK GAYA: %s\033[0m\n' "$*"; exit 1; }
[[ $(id -u) -eq 0 ]] || stop "root se chalao"
[[ -f $E ]] || stop "$E nahi mila"
cd "$D" || exit 1
val() { sed -n "s/^$1=//p" "$E" | tail -1 | tr -d "\"' \r"; }
PHONE=$(val PLAY_REVIEW_PHONE); CODE=$(val PLAY_REVIEW_OTP); UNTIL=$(val PLAY_REVIEW_UNTIL); TODAY=$(TZ=Asia/Kolkata date +%F)
late() { [[ -n $UNTIL && $UNTIL < $TODAY ]]; }

say "number: ${PHONE:-KHAALI} | code: $([[ -n $CODE ]] && echo 'laga hai' || echo KHAALI) | aakhri tareekh: ${UNTIL:-koi nahi}$(late && echo '  <-- NIKAL GAYI, login band hai')"
[[ ${1:-dekho} == chalao ]] || { [[ -n $PHONE && -n $CODE ]] && ! late && say "chalu hai" || say "band hai. Theek karne ke liye: bash $0 chalao"; exit 0; }

CHANGED=
[[ ${2:-} == naya-code ]] && CODE=
if [[ -z $PHONE || -z $CODE ]] || late; then
  [[ -n $PHONE ]] || read -r -p "Review ka number (10 ank, jo kisi grahak ya staff ka na ho): " PHONE
  [[ $PHONE =~ ^[6-9][0-9]{9}$ ]] || stop "number 10 ank ka hona chahiye"
  while [[ ! $CODE =~ ^[0-9]{6,8}$ ]]; do CODE=$(tr -dc 0-9 </dev/urandom | head -c 6); done
  UNTIL=$(date -d "$TODAY +180 days" +%F)
  BAK=$E.bak-$(date +%Y%m%d-%H%M%S); cp -p "$E" "$BAK"
  sed -i -E '/^PLAY_REVIEW_(PHONE|OTP|UNTIL)=/d' "$E"
  [[ -z $(tail -c1 "$E") ]] || echo >>"$E"
  printf 'PLAY_REVIEW_PHONE=%s\nPLAY_REVIEW_OTP=%s\nPLAY_REVIEW_UNTIL=%s\n' "$PHONE" "$CODE" "$UNTIL" >>"$E"
  CHANGED=1; say "1/3 setting theek ki, $UNTIL tak (purani file: $BAK)"
else say "1/3 setting pehle se theek"; fi

healthy() { local i; for i in $(seq 1 40); do [[ $(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q api)" 2>/dev/null) == healthy ]] && return 0; sleep 3; done; return 1; }
restart() { docker compose --profile app up -d --force-recreate api worker >/dev/null 2>&1; healthy; }
if [[ -n $CHANGED ]] && ! restart; then
  cp -p "$BAK" "$E"; restart && stop "nayi setting se API chalu nahi hui, purani wapas laga di (site chal rahi hai)"
  stop "API chalu nahi hui. Dekho: cd $D && docker compose logs --tail=30 api"
fi
say "2/3 khata:"; docker compose exec -T api node dist/cli.js play-review || stop "khata tayyar nahi hua"

post() { curl -sS -m 20 -X POST "$API/$1" -H 'Content-Type: application/json' --data-binary @-; }
R=$(printf '{"phone":"%s","purpose":"LOGIN"}' "$PHONE" | post auth/otp/send)
grep -q '"ok":true' <<<"$R" || stop "OTP wala kadam nahi chala: $(grep -oE '"code":"[A-Z_]+"' <<<"$R" | head -1) (RATE_LIMITED ho to 15 minute baad dobara)"
R=$(printf '{"phone":"%s","otp":"%s"}' "$PHONE" "$CODE" | post auth/otp/verify)
grep -q '"accessToken"' <<<"$R" || stop "login nahi hua: $(grep -oE '"code":"[A-Z_]+"' <<<"$R" | head -1)"
say "3/3 LOGIN CHAL RAHA HAI. Upar wala number aur code hi Play Console -> App content -> App access me hona chahiye."
