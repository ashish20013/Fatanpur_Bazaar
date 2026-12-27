// App flow (v2 P9d-1): a doctor joins in the app — doctor category → "डॉक्टर रजिस्ट्रेशन" → reg no + fee → sent
// (DB) → approved (API, as the admin) → panel: fee change with history (DB). Sandbox only; the test customer is a doctor
// for the run and goes back to CUSTOMER afterwards; flags go back off.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const adm = process.env.FB_ADMIN_PHONE;
const otp = process.env.FB_TEST_OTP;
const API = (process.env.FB_API_LOCAL ?? 'http://127.0.0.1:3100') + '/v1';
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const j = async (p, tok, body) => (await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  if (sql(`SELECT role FROM users WHERE id=${uid}`) === 'ADMIN') throw new Error('run this with a customer phone: it makes the phone a customer again');
  sql(`UPDATE users SET role='CUSTOMER' WHERE id=${uid}; DELETE FROM partner_applications WHERE user_id=${uid}; DELETE FROM doctor_fee_history WHERE doctor_id=${uid}; DELETE FROM doctor_profiles WHERE user_id=${uid}`);
  sql("UPDATE settings SET value='1' WHERE \\`key\\` IN ('feature_partner_apply_enabled','feature_doctor_enabled','feature_doctor_app_enabled'); UPDATE categories SET doctor_booking=1 WHERE slug='doctor'");
  await new Promise((r) => setTimeout(r, 61000)); // the API reads flags through a 60 s settings cache
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const login = async () => {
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
  };
  try {
    await page.waitForTimeout(2000);
    await login();
    // in-app navigation (a reload would drop the harness session): Home → the "डॉक्टर" category
    await page.getByRole('tab', { name: /होम/ }).or(page.getByRole('link', { name: /होम/ })).first().click();
    await page.waitForTimeout(2000);
    await page.getByText('डॉक्टर', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    let body = await texts();
    check(body.includes('डॉक्टर रजिस्ट्रेशन'), 'door on the doctor category');
    await page.getByText('डॉक्टर रजिस्ट्रेशन', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes('डॉक्टर की जानकारी (जाँच के लिए)'), 'doctor form');
    await page.getByLabel(/पूरा नाम/).first().fill('Dr Asha Verma');
    await page.getByLabel(/गाँव \/ क्षेत्र/).first().fill('Raniganj');
    await page.getByLabel(/रजिस्ट्रेशन नंबर/).first().fill('upmc-45812');
    await page.getByLabel(/किस काउंसिल/).first().fill('UP Medical Council');
    await page.getByLabel(/डिग्री/).first().fill('MBBS');
    await page.getByText('सामान्य रोग', { exact: true }).last().click();
    await page.getByText('जनरल फ़िज़ीशियन (MBBS)', { exact: true }).last().click();
    await page.getByLabel(/परामर्श फ़ीस/).first().fill('300');
    await shot(page, dir, 'doctor-1-apply');
    await page.getByText('आवेदन भेजें', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    const app = sql(`SELECT CONCAT(id,'|',doctor_reg_no,'|',doctor_fee) FROM partner_applications WHERE user_id=${uid} AND status='PENDING'`).split('|');
    check(app[1] === 'UPMC-45812' && app[2] === '300.00', 'application in DB ' + app.join(','));
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    await j('/auth/otp/send', null, { phone: adm });
    const at = (await j('/auth/otp/verify', null, { phone: adm, otp })).data.accessToken;
    check((await j(`/admin/partners/${app[0]}/approve`, at, {})).ok !== true, 'not before the papers');
    check(/अभी बाकी: काउंसिल का रजिस्ट्रेशन/.test(await texts()), 'papers asked');
    for (const k of ['REGISTRATION', 'DEGREE', 'PAN', 'AADHAAR']) sql(`INSERT INTO kyc_documents (user_id, application_id, kind, doc_no, file_path, file_mime, file_size, status) VALUES (${uid}, ${app[0]}, '${k}', '4381', 'x', 'image/jpeg', 1, 'ACCEPTED')`);
    check((await j(`/admin/partners/${app[0]}/approve`, at, {})).ok === true, 'approved');
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    // sessions were revoked on approval → a fresh app, log in again
    await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    await login();
    await page.getByText('अपनी फ़ीस, उपलब्धता और प्रोफ़ाइल', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    check(body.includes('डॉक्टर पैनल') && body.includes('UPMC-45812'), 'doctor panel');
    await page.getByLabel('परामर्श फ़ीस (₹)').first().fill('250');
    await page.waitForTimeout(400);
    await page.getByLabel(/फ़ीस क्यों बदली/).first().fill('गाँव के लिए कम');
    await page.getByText('सेव करें', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT fee FROM doctor_profiles WHERE user_id=${uid}`) === '250.00', 'fee 250 in DB');
    body = await texts();
    check(body.includes('₹300.00 → ₹250.00'), 'history in the panel');
    await page.getByRole('switch', { name: 'नई बुकिंग चालू' }).click();
    await page.waitForTimeout(2000);
    check(sql(`SELECT is_available FROM doctor_profiles WHERE user_id=${uid}`) === '1', 'available in DB');
    await shot(page, dir, 'doctor-2-panel');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 0, 'no h-scroll');
    check(errors.length === 0, 'console 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id=${uid}; DELETE FROM kyc_documents WHERE user_id=${uid} AND file_path='x'; DELETE FROM doctor_dept_map WHERE doctor_id=${uid}; DELETE FROM doctor_fee_history WHERE doctor_id=${uid}; DELETE FROM doctor_profiles WHERE user_id=${uid}`);
    sql("UPDATE settings SET value='1' WHERE \\`key\\` IN ('feature_doctor_enabled','feature_doctor_app_enabled'); UPDATE categories SET doctor_booking=0 WHERE slug='doctor'");
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
