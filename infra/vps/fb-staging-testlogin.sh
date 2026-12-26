#!/usr/bin/env bash
# fb-staging-testlogin.sh — SIRF STAGING: 4 test number + ek fixed 8-digit OTP (koi SMS nahi).
#
#   6000000001  Test Admin   (staging par GLOBAL admin — feature flags waghera test karne ke liye)
#   6000000002  Test Supervisor
#   6000000003  Test Rider (DELIVERY_BOY)
#   6000000004  Test Customer (pehli login par apne aap banega)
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

# Naya code chal raha hai? (purana API in lines ko chup-chaap ignore karta)
docker compose exec -T api grep -q TEST_LOGIN_OTP dist/config/env.js \
  || die "staging par naya code nahi hai — pehle: vps-build fbstaging v2-p2 aur vps-deploy fbstaging <tag>"

ts=$(date +%Y%m%d-%H%M%S); cp -p "$E" "$E.bak-$ts"
sed -i '/^TEST_LOGIN_/d' "$E"
OTP=""; while [[ ${#OTP} -lt 8 ]]; do OTP=$(tr -dc 0-9 </dev/urandom | head -c 8 || true); done
printf 'TEST_LOGIN_PHONES=6000000001,6000000002,6000000003,6000000004\nTEST_LOGIN_OTP=%s\nTEST_LOGIN_UNTIL=2027-03-31\n' "$OTP" >>"$E"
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

T=$(openssl rand -hex 16)
role() { docker compose exec -T -e SETUP_TOKEN="$T" api node dist/cli.js set-role --phone="$1" --role="$2" --name="$3"; }
role 6000000001 ADMIN "Test Admin"
role 6000000002 SUPERVISOR "Test Supervisor"
role 6000000003 DELIVERY_BOY "Test Rider"
# Staging par Test Admin BHI global admin (global-admin wale screen test karne ke liye). Sirf jodta hai — kisi ka
# global admin kabhi hatata nahi: pehle ye line baaki saare ADMIN (owner bhi) ko 0 kar deti thi, isliye owner ko
# staging par Settings me 403 aata tha (20 Dec). Owner ka khata hamesha global admin rahe (MASTER §4).
docker compose exec -T db sh -c 'mariadb -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE" -e "UPDATE users SET is_global_admin = 1 WHERE role = \"ADMIN\" AND phone = \"916000000001\";"'
echo "3/3 test accounts ✅ (staging me Test Admin bhi global admin hai)"
echo
echo "OTP yahan save hai (chat me paste mat kariye):  grep TEST_LOGIN_OTP $E"
