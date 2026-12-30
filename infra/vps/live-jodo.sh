#!/usr/bin/env bash
# LIVE me sab kuch jodta hai: sadak ka raasta, app ki call, Google Maps ki teen key, sawari.
#   bash live-jodo.sh            sab kadam; jo pehle se theek hai use chhodta hai, dobara chalana surakshit hai
#   bash live-jodo.sh wapas      naksha OSM, call aur sawari band (key aur network lage rehte hain)
# Key ya secret kahin nahi chhapta. Google key staging ke panel se live me jaati hai, isi server ke andar.
set -uo pipefail
ROOT=${VPS_ROOT:-/srv}; P=fatanpurbazaar; C=$P-api-1; S=fbstaging-api-1
RELAY=${RELAY_DIR:-$ROOT/callrelay}; GEO=${GEO_DIR:-$ROOT/georoute}
STAMP=$(date +%Y%m%d-%H%M%S)
say() { printf '\n\033[1;32m==>\033[0m %s\n' "$*"; }
ok() { echo "   ✅ $*"; }; bad() { echo "   ❌ $*"; }
[[ $(id -u) -eq 0 ]] || { echo "root se chalao"; exit 1; }
[[ $(docker inspect -f '{{.State.Running}}' "$C" 2>/dev/null) == true ]] || { bad "$C chal nahi raha"; exit 1; }

on_net() { docker inspect -f '{{json .NetworkSettings.Networks}}' "$1" 2>/dev/null | grep -q '"georoute"'; }
api_ok() { # container
  for _ in {1..30}; do
    docker exec "$1" node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null && return 0
    sleep 2
  done; return 1
}
join() { # project: uski API ko raasta wali seva ke network me jodna
  local d=$ROOT/$1 c=$1-api-1 o bak=''
  o=$d/compose.override.yaml
  on_net "$c" && { ok "$1: pehle se juda hai"; return 0; }
  docker network inspect georoute >/dev/null 2>&1 || { bad "georoute network nahi mila: $GEO/bin/georoute.sh status dekhein"; return 1; }
  [[ -f $o ]] && { bak=$o.$STAMP.old; cp -p "$o" "$bak"; }
  if [[ ! -f $o ]]; then
    printf '# georoute-attach\nservices:\n  api:\n    networks: [backend, edge, georoute]\nnetworks:\n  georoute: { external: true }\n' >"$o"
  elif grep -q '^# vps-ram.sh' "$o" && ! grep -q 'georoute' "$o"; then
    sed -i 's/^    networks: \[front\]$/    networks: [front, georoute]/' "$o"
    printf '  georoute: { external: true } # georoute-attach\n' >>"$o"
  else bad "$o me anjaan cheez hai, chhoda"; rm -f "$bak"; return 1; fi
  dcp() { (cd "$d" && docker compose --profile app "$@"); }
  if dcp config -q 2>/dev/null && dcp up -d --no-deps api >/dev/null 2>&1 && api_ok "$c" && on_net "$c"; then ok "$1: jud gaya, API chal rahi hai"; return 0; fi
  if [[ -n $bak ]]; then cp -p "$bak" "$o"; else rm -f "$o"; fi
  dcp up -d --no-deps api >/dev/null 2>&1; api_ok "$c" && bad "$1: nahi juda, purani haalat wapas (API theek)" || bad "$1: API jawab nahi de rahi, ye output turant bhejein"
  return 1
}

read -r -d '' READ_KEYS <<'JS' || true
const D = '/app/apps/api/dist';
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require(`${D}/app.module.js`);
const { SettingsService } = require(`${D}/modules/settings/settings.service.js`);
(async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const s = app.get(SettingsService);
  const out = { google_maps_web_key: await s.str('google_maps_web_key', ''), google_maps_android_key: await s.str('google_maps_android_key', ''), google_maps_server_key: await s.secret('google_maps_server_key') };
  require('node:fs').writeSync(1, '\u0001' + JSON.stringify(out) + '\u0001');
  process.exit(0);
})().catch(() => process.exit(1));
JS

read -r -d '' WRITE <<'JS' || true
const D = '/app/apps/api/dist';
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require(`${D}/app.module.js`);
const { SettingsService } = require(`${D}/modules/settings/settings.service.js`);
const { AuditService } = require(`${D}/modules/audit/audit.service.js`);
const { RideVehiclesService } = require(`${D}/modules/rides/ride-vehicles.service.js`);
const { KNEX } = require(`${D}/database/knex.provider.js`);
const say = (ok, t) => console.log(`   ${ok ? '✅' : '❌'} ${t}`);
const status = async (url) => { try { return (await fetch(url, { signal: AbortSignal.timeout(8000) })).status; } catch { return 0; } };

(async () => {
  const given = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  await app.init();
  const [settings, audit, db] = [app.get(SettingsService), app.get(AuditService), app.get(KNEX)];
  const owner = await db('users').where({ is_global_admin: 1, status: 'ACTIVE' }).orderBy('id').first('id', 'role');
  const save = async (label, changes) => {
    try {
      const { before, after } = await settings.update(changes, Number(owner.id), true, true);
      await audit.log({ actorId: Number(owner.id), actorRole: owner.role, action: 'settings.change', entityType: 'settings', before, after });
      say(true, label);
    } catch (e) { say(false, `${label}: ${e.response?.reason ?? e.message}`); }
  };
  const str = (k) => settings.str(k, '');

  if (given.off) {
    await save('Naksha OSM, call aur sawari band', { map_mode: 'OSM', feature_voice_call_enabled: '0', feature_rides_enabled: '0', feature_rides_app_enabled: '0' });
    process.exit(0);
  }

  const geo = await status('http://georoute:8002/status');
  if (geo === 200) await save('Sadak ka raasta: VALHALLA', { routing_provider: 'VALHALLA', routing_url: 'http://georoute:8002' });
  else say(false, `Sadak ka raasta: seva se jawab ${geo || 'nahi'}, setting nahi badli`);

  const keys = Object.entries(given.google ?? {}).filter(([, v]) => v);
  const fresh = {};
  for (const [k, v] of keys) if (!(k === 'google_maps_server_key' ? await settings.secret(k) : await str(k))) fresh[k] = v;
  if (Object.keys(fresh).length) await save(`Google Maps: ${Object.keys(fresh).length} key live me lagi`, fresh);
  const all = (await str('google_maps_web_key')) && (await str('google_maps_android_key')) && (await settings.secret('google_maps_server_key'));
  const counter = await status('http://mapswitch:8010/health');
  if (all && counter === 200) await save('Naksha: AUTO (Google, muft seema ke paas apne aap OSM)', { map_mode: 'AUTO', map_switch_url: 'http://mapswitch:8010' });
  else say(false, `Google naksha abhi nahi: ${all ? '' : 'teeno key nahi hain. '}${counter === 200 ? '' : `ginti seva ka jawab ${counter || 'nahi'}`}`);

  if (given.turn) {
    await save('Call server juda (fbprod)', given.turn);
    await save('App/website me call chalu', { feature_voice_call_enabled: '1' });
  } else say(false, 'Call server ki chaabi nahi mili, call band rahi');

  const day = (n) => new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
  const vehicles = app.get(RideVehiclesService);
  if (!(await vehicles.legalChecks()).some((l) => l.validUntil >= day(0))) {
    await vehicles.addLegalCheck({ checkedOn: day(0), validUntil: day(180),
      summary: 'मालिक का बयान (30 दिसंबर 2026): अधिकारी से मौखिक बात हुई। उन्होंने कहा कि इस इलाके के लिए अभी ऐसा कोई नियम नहीं है, सेवा शुरू कर सकते हैं; आगे नियम बने तो मंज़ूरी ले लेना। लिखित आदेश अभी नहीं है। मालिक की ज़िम्मेदारी पर चालू।',
    }, { id: Number(owner.id), role: owner.role, isGlobalAdmin: true }, 'server');
    say(true, `Sawari: Legal check ka record, ${day(180)} tak`);
  }
  await save('Sawari chalu (bike), website aur app', { feature_rides_enabled: '1', feature_rides_app_enabled: '1', ride_bike_enabled: '1' });
  process.exit(0);
})().catch((e) => { console.log('   ❌ RUK GAYA:', e.message); process.exit(1); });
JS

node_in() { docker exec -i -w /app/apps/api "$1" node -e "$2"; }

if [[ ${1:-} == wapas ]]; then printf '{"off":true}' | node_in "$C" "$WRITE"; exit; fi
[[ -z ${1:-} ]] || { sed -n '2,5p' "$0"; exit 1; }

say "1/3 Sadak ka raasta: network"
join "$P"
api_ok "$C" || { bad "API theek nahi, aage kuch nahi kiya. Ye output bhejein"; exit 1; }
[[ $(docker inspect -f '{{.State.Running}}' "$S" 2>/dev/null) == true && -f $ROOT/fbstaging/compose.yaml ]] && join fbstaging

say "2/3 Call server: live ka apna naam (fbprod)"
SECRET=$RELAY/tenants/fbprod.secret
if [[ -s $SECRET ]]; then ok "fbprod pehle se hai"
elif [[ -x $RELAY/bin/callrelay.sh ]] && "$RELAY/bin/callrelay.sh" add-tenant fbprod >/dev/null 2>&1 && [[ -s $SECRET ]]; then ok "fbprod bana"
else bad "fbprod nahi bana: $RELAY/bin/callrelay.sh status ka output bhejein"; fi
DOMAIN=$(grep -E '^RELAY_DOMAIN=' "$RELAY/.env" 2>/dev/null | tail -1 | cut -d= -f2-); DOMAIN=${DOMAIN:-turn.shrigwal.com}

say "3/3 Panel ki setting"
GOOGLE=$(node_in "$S" "$READ_KEYS" 2>/dev/null | tr -d '\n' | awk -F'\001' '{print $2}')
[[ $GOOGLE == \{* ]] || { bad "staging se Google key nahi padhi gayi"; GOOGLE='{}'; }
{
  printf '{"google":%s' "$GOOGLE"
  [[ -s $SECRET ]] && printf ',"turn":{"turn_url":"turn:%s:3478?transport=udp,turn:%s:3478?transport=tcp","stun_urls":"stun:%s:3478","turn_tenant":"fbprod","turn_secret":"%s"}' "$DOMAIN" "$DOMAIN" "$DOMAIN" "$(tr -d '\r\n' <"$SECRET")"
  printf '}'
} | node_in "$C" "$WRITE"
unset GOOGLE
echo; echo "Ab chalayein: bash live-jaanch.sh   aur dono output bhejein."
