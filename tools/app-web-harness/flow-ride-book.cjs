// App flow (customer, v2 P10b): rides on (sandbox DB, a ready bike for the test rider) → Home "सवारी बुक करें" → saved
// address as pickup → drop on the map (dragged) + name → server fare → book from wallet → ride page: "राइडर ढूँढ रहे
// हैं" + 4-digit code → (rider takes it through the API) → page shows the rider + vehicle → cancel shows the fee first.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const rider = process.env.FB_RIDER_PHONE;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q.replace(/`/g, '\\`')}"`).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body } = {}) => (await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const rid = sql(`SELECT id FROM users WHERE phone LIKE '%${rider}'`);
  const set = (on) => sql(`UPDATE settings SET value='${on ? 1 : 0}' WHERE \`key\` IN ('feature_rides_enabled','feature_rides_app_enabled','ride_bike_enabled')`);
  try {
    sql(`UPDATE rides SET status='CANCELLED' WHERE (customer_id=${cid} OR rider_id=${rid}) AND status NOT IN ('COMPLETED','CANCELLED','EXPIRED')`);
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE rider_id=${rid} OR reg_no='UP72HB2020'`);
    sql(`INSERT INTO ride_vehicles (rider_id, kind, reg_no, model, seats, status) VALUES (${rid}, 'BIKE', 'UP72HB2020', 'Harness bike', 1, 'APPROVED')`);
    const vid = sql(`SELECT id FROM ride_vehicles WHERE reg_no='UP72HB2020'`);
    for (const k of ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR']) sql(`INSERT INTO ride_vehicle_docs (vehicle_id, rider_id, kind, expires_on, file_path, file_mime, file_size, status) VALUES (${vid}, ${rid}, '${k}', ${k === 'RC' ? 'NULL' : "'2030-01-01'"}, 'x', 'image/jpeg', 1, 'ACCEPTED')`);
    sql(`UPDATE staff_profiles SET is_available=1 WHERE user_id=${rid}`);
    sql(`UPDATE wallets SET balance=1000 WHERE user_id=${cid}`);
    set(true);
    await new Promise((r) => setTimeout(r, 61000)); // the API keeps settings for 60 s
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
    await page.getByRole('tab', { name: /होम/ }).or(page.getByRole('link', { name: /होम/ })).first().click().catch(() => {});
    await page.waitForTimeout(3000);
    const chip = page.getByText('सवारी', { exact: true }).first();
    check(await chip.waitFor({ timeout: 15000 }).then(() => true, () => false), 'Home shows "सवारी"');
    await chip.click();
    await page.waitForTimeout(3000);
    check(await page.getByText('मेरे पते से', { exact: true }).isVisible().catch(() => false), 'saved address offered as pickup');
    await page.getByText('नक्शे पर जगह चुनें', { exact: true }).click();
    await page.waitForTimeout(2500);
    const vp = page.viewportSize();
    await page.mouse.move(vp.width / 2, vp.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(vp.width / 2 - i * 12, vp.height / 2 + i * 12, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    await page.getByText('यही सही जगह है', { exact: true }).last().click();
    await page.waitForTimeout(800);
    await page.getByLabel(/उस जगह का नाम/).fill('रानीगंज बस अड्डा');
    await page.getByText('किराया देखें', { exact: true }).click();
    const fare = page.getByText(/^₹\d+\.\d\d$/).first();
    check(await fare.waitFor({ timeout: 10000 }).then(() => true, () => false), `server fare shown (${await fare.textContent().catch(() => '?')})`);
    check(await page.getByText(/राइडर ड्यूटी पर/).first().isVisible().catch(() => false), 'riders on duty shown');
    await shot(page, dir, 'ride-book-app');
    await page.getByText(/^सवारी बुक करें · ₹/).click();
    await page.waitForTimeout(3500);
    check(await page.getByText('राइडर ढूँढ रहे हैं', { exact: true }).waitFor({ timeout: 10000 }).then(() => true, () => false), 'ride page: finding a rider');
    const no = sql(`SELECT ride_number FROM rides WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
    const code = sql(`SELECT ride_otp FROM rides WHERE ride_number='${no}'`);
    check(await page.getByText(code, { exact: true }).isVisible().catch(() => false), 'code shown');
    // the rider takes it (API)
    await j('/auth/otp/send', { body: { phone: rider } });
    const rt = (await j('/auth/otp/verify', { body: { phone: rider, otp } })).data.accessToken;
    const acc = await j(`/rider/rides/${no}/accept`, { token: rt, body: {} });
    check(acc.ok === true, 'rider took it (API)');
    await page.waitForTimeout(11000); // the page refreshes every 10 s
    check(await page.getByText('राइडर आ रहे हैं', { exact: true }).isVisible().catch(() => false), 'page: rider on the way');
    check(await page.getByText(/UP72HB2020/).isVisible().catch(() => false), 'page: vehicle number');
    // P10c — the rider's position (sent through the API) shows on the customer's ride page; SOS goes to customer care
    await j(`/rider/rides/${no}/location`, { token: rt, body: { lat: 25.7471234, lng: 81.9551234, accuracy: 20, ts: Date.now() } });
    await page.waitForTimeout(11000);
    check(await page.getByText('राइडर कहाँ हैं', { exact: true }).isVisible().catch(() => false), 'page: where the rider is');
    check(await page.getByText('अभी की जगह', { exact: true }).isVisible().catch(() => false), 'page: live position');
    await page.getByText('SOS — मदद चाहिए', { exact: true }).click();
    await page.waitForTimeout(500);
    await page.getByText('हाँ, अभी मदद भेजें', { exact: true }).click();
    check(await page.getByText(/मदद का संदेश कस्टमर केयर को भेज दिया/).waitFor({ timeout: 10000 }).then(() => true, () => false), 'SOS sent');
    check(sql(`SELECT COUNT(*) FROM ride_sos s JOIN rides r ON r.id=s.ride_id WHERE r.ride_number='${no}' AND s.raised_role='CUSTOMER' AND s.lat IS NOT NULL`) === '1', 'SOS stored with the phone position');
    sql(`UPDATE settings SET value='15.00' WHERE \`key\`='ride_cancel_fee'`);
    await page.getByText('सवारी रद्द करें', { exact: true }).click();
    await page.waitForTimeout(800);
    check(await page.getByText(/कटेंगे|पूरा पैसा/).first().isVisible().catch(() => false), 'cancel tells the money first');
    await shot(page, dir, 'ride-detail-app');
    check(errors.length === 0, `no page errors (${errors.length})`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE settings SET value='0.00' WHERE \`key\`='ride_cancel_fee'`);
    sql(`UPDATE ride_sos SET handled_at=NOW(), handled_note='harness' WHERE handled_at IS NULL`);
    sql(`UPDATE rides SET status='CANCELLED' WHERE (customer_id=${cid} OR rider_id=${rid}) AND status NOT IN ('COMPLETED','CANCELLED','EXPIRED')`);
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE reg_no='UP72HB2020'`);
    set(false);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
