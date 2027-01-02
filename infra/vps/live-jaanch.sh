#!/usr/bin/env bash
# LIVE panel ki poori haalat ek jagah. Sirf padhta hai: kaun si chaabi lagi hai, kya khaali hai, kya atka hai.
#   bash live-jaanch.sh
# Kisi chaabi, password, phone number ya grahak ka naam nahi dikhata.
set -uo pipefail
C=fatanpurbazaar-api-1
[[ $(id -u) -eq 0 ]] || { echo "root se chalao"; exit 1; }

docker exec -i -w /app/apps/api "$C" node - <<'JS'
const { NestFactory } = require('@nestjs/core');
const D = '/app/apps/api/dist';
const { AppModule } = require(`${D}/app.module.js`);
const { SettingsService } = require(`${D}/modules/settings/settings.service.js`);
const { KNEX } = require(`${D}/database/knex.provider.js`);

const line = (ok, name, extra = '') => console.log(`   ${ok === true ? '✅' : ok === false ? '❌' : '⬜'} ${name}${extra ? ': ' + extra : ''}`);
const head = (t) => console.log(`\n${t}`);
const reach = async (url, headers) => { try { return (await fetch(url, { headers, signal: AbortSignal.timeout(8000) })).status; } catch { return 0; } };

async function report(settings, db) {
  const has = (k) => settings.secret(k).then((v) => v !== '');
  const str = (k) => settings.str(k, '');
  const n = async (q) => Number((await q.count({ n: '*' }).first()).n);
  const by = async (q, col) => (await q.select(col).count({ n: '*' }).groupBy(col)).map((r) => `${r[col]} ${r.n}`).join(', ') || 'koi nahi';

  head('CHAABIYAN (Settings → Integrations / Payment)');
  const otp = process.env.SMS_DRIVER || 'null';
  line(otp !== 'null', 'OTP SMS', otp === 'null' ? 'nahi' : otp);
  const [appId, mode, secret] = [await str('cashfree_app_id'), (await str('cashfree_mode')) || 'TEST', await settings.secret('cashfree_secret_key')];
  if (appId && secret) {
    const code = await reach(`https://${mode === 'PROD' ? 'api' : 'sandbox'}.cashfree.com/pg/orders/fb-key-check`, { 'x-client-id': appId, 'x-client-secret': secret, 'x-api-version': (await str('cashfree_api_version')) || '2025-01-01' });
    line(code === 404, `Cashfree (${mode}), gateway ${(await settings.bool('gateway_enabled')) ? 'chalu' : 'band'}`, code === 404 ? 'chaabi Cashfree ne maan li' : `Cashfree ka jawab ${code || 'nahi aaya'}`);
  } else line(false, 'Cashfree', 'App ID ya Secret Key nahi / nahi khulti');
  line((await has('fcm_service_account')) || !!process.env.FIREBASE_SERVICE_ACCOUNT, 'Firebase (app ki ghanti)');
  line((await has('vapid_private_key')) || !!process.env.VAPID_PRIVATE_KEY, 'Web Push (website ki soochna)');
  line(!!(await str('turn_url')) && (await has('turn_secret')), 'Call server (TURN)', `naam ${(await str('turn_tenant')) || '-'}`);
  line(!!(await str('google_maps_web_key')), 'Google Maps: website');
  line(!!(await str('google_maps_android_key')), 'Google Maps: Android');
  line(await has('google_maps_server_key'), 'Google Maps: server');
  line((await reach(`${(await str('map_switch_url')) || 'http://mapswitch:8010'}/health`)) > 0, 'Naksha ginti seva se jod', `mode ${await str('map_mode')}`);
  line((await reach(`${(await str('routing_url')) || 'http://georoute:8002'}/status`)) === 200, 'Sadak ka raasta (georoute) se jod', `chuna hua ${await str('routing_provider')}`);
  line(!!(await str('smtp_host')) && (await has('smtp_password')), 'Email (SMTP)');
  line(!!(await str('android_cert_sha256')), 'Android signing SHA-256');
  for (const [k, name] of [['store_address', 'Dukan ka pata'], ['email', 'Support email'], ['whatsapp_number', 'WhatsApp number'], ['playstore_url', 'Play Store link'], ['social_facebook_url', 'Facebook link'], ['social_instagram_url', 'Instagram link'], ['social_youtube_url', 'YouTube link']]) line(!!(await str(k)), name);

  head('FEATURE');
  const flags = [...(await settings.all()).values()].filter((r) => /^feature_.*_enabled$/.test(r.key));
  const names = (v) => flags.filter((r) => r.value === v).map((r) => r.key.replace(/^feature_|_enabled$/g, '')).sort().join(', ');
  console.log(`   chalu: ${names('1')}\n   band : ${names('0')}`);
  console.log(`   sawari ₹/km: ${(await Promise.all(['bike', 'scooty', 'erickshaw', 'auto', 'taxi', 'bolero'].map(async (k) => `${k} ${await str(`ride_rate_${k}_per_km`)}${(await settings.bool(`ride_${k}_enabled`)) ? ' (chalu)' : ''}`))).join(', ')}`);

  head('BHARNA BAAKI (grahak ko khaali dikhega)');
  const count = async (name, q, need = 1) => { const x = await n(q); line(x >= need ? true : null, name, String(x)); };
  await count('Product, chalu', db('products').where({ is_available: 1 }));
  line(null, 'Bina photo wale product', String(await n(db('products as p').where('p.is_available', 1).whereNotExists(db('product_images as i').whereRaw('i.product_id=p.id')))));
  await count('Gaon, chalu', db('villages').where({ is_active: 1 }));
  line(null, 'Gaon bina naksha-jagah', String(await n(db('villages').where({ is_active: 1 }).where((q) => q.whereNull('latitude').orWhere('latitude', 0)))));
  await count('Delivery zone', db('service_zones').where({ is_active: 1 }));
  await count('Dukan (seller)', db('sellers').where({ status: 'ACTIVE', is_default: 0 }));
  await count('Rider', db('users').where({ role: 'DELIVERY_BOY', status: 'ACTIVE' }));
  console.log(`   Sawari ki gaadi: ${await by(db('ride_vehicles'), 'status')}`);
  await count('Mistri/mazdoor', db('worker_profiles'));
  await count('Doctor, soochi me', db('doctor_profiles').where({ is_listed: 1 }));
  await count('Medical store', db('med_stores').whereNull('blocked_reason'));
  await count('Jaanch kendra + aspatal', db('care_centres').whereNull('blocked_reason'));
  await count('School', db('listings').whereNotIn('status', ['PENDING', 'REJECTED']));
  await count('Bhav (kheti/mandi/sona) jinme rate hai', db('rate_items').where({ is_active: 1 }).where('rate', '>', 0));
  console.log(`   Khabar/naukri/zameen/vakil: ${(await db('board_posts').select('kind', 'status').count({ n: '*' }).groupBy('kind', 'status')).map((r) => `${r.kind} ${r.status} ${r.n}`).join(', ') || 'koi nahi'}`);
  await count('Testimonial', db('testimonials').where({ is_active: 1 }));

  head('JAWAB KA INTEZAAR');
  console.log(`   Partner aavedan: ${await by(db('partner_applications'), 'status')}`);
  console.log(`   Chat bina jawab: ${await n(db('support_threads').where('unread_staff', '>', 0))} | parchi ki photo: ${await by(db('list_photos'), 'status')}`);
  console.log(`   Order: ${await by(db('orders'), 'status')}`);
  for (const o of await db('orders').whereIn('status', ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP']).select('order_number', 'status', 'placed_at').orderBy('id').limit(10)) console.log(`      ${o.order_number} ${o.status} ${new Date(o.placed_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
  console.log(`   Phone jin par ghanti ja sakti hai: ${await n(db('device_tokens').where({ is_active: 1 }))}`);
  console.log(`   Fail hue kaam (7 din): ${(await db('jobs').whereNotNull('failed_at').whereRaw('failed_at > NOW() - INTERVAL 7 DAY').select('type').count({ n: '*' }).groupBy('type')).map((r) => `${r.type} ${r.n}`).join(', ') || 'koi nahi'}`);
}

(async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    await app.init();
    const [settings, db] = [app.get(SettingsService), app.get(KNEX)];
    await report(settings, db);
  } finally {
    await app.close();
  }
  process.exit(0);
})().catch((e) => { console.log('RUK GAYA:', e.message); process.exit(1); });
JS
rc=$?; echo; exit $rc
