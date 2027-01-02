#!/usr/bin/env bash
# fb-staging-testlogin.sh — SIRF STAGING: har role ka ek tayyar login + ek hi pakka 8-digit OTP (koi SMS nahi).
#
# Number 6000000001 se 6000000014 tak; kaun kya hai, script ant me khud chhaapti hai
# (soochi: apps/api/src/database/seeds/test-accounts.ts). Dobara chalao to OTP wahi rehta hai aur jo khata
# jaanch me bigad gaya ho wo theek ho jaata hai. Naya OTP chahiye ho to:  fb-staging-testlogin.sh --new-otp
#
# Live (/srv/fatanpurbazaar) ko ye script chhoota bhi nahi. API khud bhi in lines ke saath
# live par start hone se mana karti hai (ALLOWED_ORIGINS staging nahi → boot error).
# Rollback: script jo .bak file banati hai use wapas copy karke api/worker recreate.
set -euo pipefail
umask 077
S=/srv/fbstaging; E=$S/app.env
die() { echo "❌ $*"; exit 1; }
[[ -f $E ]] || die "$E nahi mila"
grep -E '^ALLOWED_ORIGINS=' "$E" | grep -q staging || die "ye staging ki env nahi lagti — ruk gaya"
cd "$S"

# Naya code chal raha hai? (purana API 6 se zyada number par start hi nahi hoga)
docker compose exec -T api test -f dist/database/seeds/test-accounts.js \
  || die "staging par naya code nahi hai — pehle: vps-build fbstaging v2-p2 aur vps-deploy fbstaging <tag>"

ts=$(date +%Y%m%d-%H%M%S); cp -p "$E" "$E.bak-$ts"
OTP=$(sed -n 's/^TEST_LOGIN_OTP=\([0-9]\{8\}\)$/\1/p' "$E" | tail -1)
[[ ${1:-} == --new-otp ]] && OTP=""
while [[ ${#OTP} -lt 8 ]]; do OTP=$(tr -dc 0-9 </dev/urandom | head -c 8 || true); done
PHONES=$(seq -s, 6000000001 6000000014)
sed -i '/^TEST_LOGIN_/d' "$E"
[[ -z $(tail -c1 "$E") ]] || echo >>"$E"
printf 'TEST_LOGIN_PHONES=%s\nTEST_LOGIN_OTP=%s\nTEST_LOGIN_UNTIL=2027-12-31\n' "$PHONES" "$OTP" >>"$E"
echo "1/3 app.env me test login jod diya (backup: $E.bak-$ts)"

docker compose up -d --force-recreate api worker >/dev/null
s=starting
for _ in $(seq 1 40); do
  s=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q api)" 2>/dev/null || echo starting)
  [[ $s == healthy ]] && break; sleep 3
done
if [[ $s != healthy ]]; then
  docker compose logs --tail=15 api
  die "api healthy nahi hua. Rollback: cp $E.bak-$ts $E && cd $S && docker compose up -d --force-recreate api worker"
fi
echo "2/3 api restart ✅ healthy"

echo "3/3 test khate:"; echo
docker compose exec -T api node dist/cli.js test-accounts
echo
echo "Sabka OTP (chat me paste mat kariye):  grep TEST_LOGIN_OTP $E"
echo "Koi panel na dikhe to Global Admin → Features me us feature ko ON kariye."
