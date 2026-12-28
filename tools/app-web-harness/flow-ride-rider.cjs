// App flow (rider, v2 P10b): a paid ride waiting (made through the API by the test customer) → rider dashboard
// "सवारी" → offer → "यह सवारी लूँ" → "मैं पहुँच गया" → wrong code refused → right code → "सवारी पूरी" → earning in
// the wallet ledger. Sandbox only; switches go back off.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const cus = process.env.FB_CUSTOMER_PHONE;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q.replace(/`/g, '\\`')}"`).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body } = {}) => (await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const rid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}'`);
  const set = (on) => sql(`UPDATE settings SET value='${on ? 1 : 0}' WHERE \`key\` IN ('feature_rides_enabled','ride_bike_enabled')`);
  try {
    sql(`UPDATE rides SET status='CANCELLED' WHERE (customer_id=${cid} OR rider_id=${rid}) AND status NOT IN ('COMPLETED','CANCELLED','EXPIRED')`);
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE rider_id=${rid} OR reg_no='UP72HC3030'`);
    sql(`INSERT INTO ride_vehicles (rider_id, kind, reg_no, model, seats, status) VALUES (${rid}, 'BIKE', 'UP72HC3030', 'Harness bike', 1, 'APPROVED')`);
    const vid = sql(`SELECT id FROM ride_vehicles WHERE reg_no='UP72HC3030'`);
    for (const k of ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR']) sql(`INSERT INTO ride_vehicle_docs (vehicle_id, rider_id, kind, expires_on, file_path, file_mime, file_size, status) VALUES (${vid}, ${rid}, '${k}', ${k === 'RC' ? 'NULL' : "'2030-01-01'"}, 'x', 'image/jpeg', 1, 'ACCEPTED')`);
    sql(`UPDATE staff_profiles SET is_available=1 WHERE user_id=${rid}`);
    sql(`UPDATE wallets SET balance=1000 WHERE user_id=${cid}`);
    set(true);
    await new Promise((r) => setTimeout(r, 61000));
    // the customer books through the API, from his saved address
    await j('/auth/otp/send', { body: { phone: cus } });
    const ct = (await j('/auth/otp/verify', { body: { phone: cus, otp } })).data.accessToken;
    const a = (await j('/users/me/addresses', { token: ct })).data.find((x) => x.lat !== null && x.isServiceable);
    const body = { kind: 'BIKE', pickup: { lat: Number(a.lat), lng: Number(a.lng), label: 'हार्नेस घर', villageId: a.villageId }, drop: { lat: Number(a.lat) + 0.03, lng: Number(a.lng), label: 'हार्नेस बाज़ार' } };
    const q = (await j('/rides/quote', { body })).data;
    const b = await j('/rides', { token: ct, body: { ...body, payMethod: 'WALLET', quotedFare: q.fare } });
    check(b.ok === true, `customer booked (API) ${b.data?.rideNumber ?? JSON.stringify(b.error).slice(0, 120)}`);
    const no = b.data.rideNumber;
    const code = b.data.otp;
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    const { browser, page, errors } = await openApp();
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    await page.getByText('सवारी', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    check(await page.getByText('हार्नेस घर → हार्नेस बाज़ार').isVisible().catch(() => false), 'offer listed');
    await page.getByText('यह सवारी लूँ', { exact: true }).first().click();
    check(await page.getByText('सवारी आपकी — पिकअप पर पहुँचें।').waitFor({ timeout: 8000 }).then(() => true, () => false), 'took it');
    // P10c — the screen shares the position while the ride is on (harness GPS: 25.742, 81.954)
    check(await page.getByText(/आपकी जगह ग्राहक को नक्शे पर दिख रही है/).filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'told the position is shared');
    await page.waitForTimeout(2500);
    check(sql(`SELECT last_lat FROM rides WHERE ride_number='${no}'`) === '25.7420000', 'position reached the ride (exact)');
    check(await page.getByText('SOS — मदद चाहिए', { exact: true }).isVisible().catch(() => false), 'SOS button on the ride');
    await page.getByText('मैं पहुँच गया', { exact: true }).click();
    await page.waitForTimeout(1500);
    check(sql(`SELECT status FROM rides WHERE ride_number='${no}'`) === 'ARRIVED', 'arrived in DB');
    await page.getByLabel('ग्राहक का कोड (4 अंक)').fill(code === '0000' ? '1111' : '0000');
    await page.getByText('सवारी शुरू', { exact: true }).click();
    check(await page.getByText(/कोड सही नहीं/).waitFor({ timeout: 6000 }).then(() => true, () => false), 'wrong code refused');
    await page.getByLabel('ग्राहक का कोड (4 अंक)').fill(code);
    await page.getByText('सवारी शुरू', { exact: true }).click();
    await page.getByText('सवारी पूरी', { exact: true }).waitFor({ timeout: 8000 });
    await shot(page, dir, 'ride-rider-app');
    await page.getByText('सवारी पूरी', { exact: true }).click();
    check(await page.getByText('सवारी पूरी — कमाई वॉलेट में।').waitFor({ timeout: 8000 }).then(() => true, () => false), 'finished');
    const earned = sql(`SELECT t.amount FROM wallet_transactions t JOIN wallets w ON w.id=t.wallet_id WHERE w.user_id=${rid} AND t.reference_id='${no}' AND t.source='RIDER_EARNING'`);
    check(earned === q.fare, `earning in the ledger (₹${earned})`);
    // the wrong code above is a 422 on purpose; anything else is a real error
    const real = errors.filter((e) => !/status of 422/.test(e));
    check(real.length === 0, `no page errors (${real.length}) ${real.join(' | ').slice(0, 200)}`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE rides SET status='CANCELLED' WHERE (customer_id=${cid} OR rider_id=${rid}) AND status NOT IN ('COMPLETED','CANCELLED','EXPIRED')`);
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE reg_no='UP72HC3030'`);
    set(false);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
