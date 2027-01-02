// App flow (v2 P14i, C217–C221): a hospital on one phone, a patient on the other — departments → price list → ICU for two days with an ambulance now →
// left → code → paper → money; an OPD cancelled; then an ambulance nobody sent, which the admin sends. Sandbox only: the test rider is the hospital for this run.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_CUSTOMER_PHONE: cus, FB_RIDER_PHONE: rid, FB_ADMIN_PHONE: adm, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}' LIMIT 1`);
  const r = sql(`SELECT id FROM users WHERE phone LIKE '%${rid}' LIMIT 1`);
  const was = sql(`SELECT name FROM users WHERE id=${r}`);
  const shops = `SELECT id FROM sellers WHERE user_id=${r}`;
  const mine = `SELECT id FROM care_bookings WHERE customer_id=${cid}`;
  const back = () => sql(`DELETE FROM escalations WHERE kind LIKE 'CARE%'; DELETE FROM care_centre_depts WHERE seller_id IN (${shops}); DELETE FROM kyc_documents WHERE user_id=${r} AND kind='AMBULANCE'; DELETE FROM care_reports WHERE booking_id IN (${mine}); DELETE FROM care_booking_items WHERE booking_id IN (${mine}); DELETE FROM care_bookings WHERE customer_id=${cid}; DELETE FROM care_services WHERE seller_id IN (${shops}); DELETE FROM care_centres WHERE seller_id IN (${shops}); DELETE FROM seller_ledger WHERE seller_id IN (${shops}); DELETE FROM sellers WHERE user_id=${r}; UPDATE users SET role='DELIVERY_BOY', name='${was}' WHERE id=${r}`);
  back();
  sql(`UPDATE settings SET value='1' WHERE \`key\` IN ('feature_hospital_enabled','feature_hospital_app_enabled','feature_doctor_enabled','feature_support_chat_enabled'); UPDATE wallets SET balance=10000 WHERE user_id=${cid}; UPDATE users SET role='SELLER', name='शिवनारायण सिंह' WHERE id=${r}; INSERT INTO sellers (user_id, name, slug, address, commission_pct) VALUES (${r}, 'माँ शारदा अस्पताल', 'hosp-flow-${r}', 'प्रतापगढ़ रोड, पेट्रोल पंप के आगे', 0)`);
  sql(`INSERT INTO care_centres (seller_id, kind, reg_no, reg_till, doctor, doctor_reg, types) SELECT id, 'HOSPITAL', 'CMO/PBH/H/2025/41', CURDATE() + INTERVAL 400 DAY, 'डॉ. एस एन सिंह', 'UPMC22110', 'OPD,ICU,OPERATION' FROM sellers WHERE user_id=${r}; INSERT INTO care_centre_depts (seller_id, dept_id) SELECT s.id, d.id FROM sellers s JOIN doctor_depts d WHERE s.user_id=${r} ORDER BY d.id LIMIT 2; INSERT INTO kyc_documents (user_id, kind, doc_no, file_path, file_mime, file_size, status) VALUES (${r}, 'AMBULANCE', 'UP72T4410', 'x', 'image/jpeg', 1, 'ACCEPTED')`);
  const a = await openApp();
  const b = await openApp({ width: 320 });
  const see = (p, t, ms = 14000) => p.getByText(t).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (p, t) => p.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).last().click();
  const login = async (p, phone, staff) => {
    await p.waitForTimeout(2000);
    await p.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(p.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click();
    await tap(p, 'लॉगिन करें'); await p.waitForTimeout(1000);
    await p.locator('input:visible').first().fill(phone); await tap(p, /OTP भेजें/); await p.waitForTimeout(2500);
    await p.locator('input:visible').first().fill(otp); await tap(p, /लॉगिन करें|आगे बढ़ें|सत्यापित/); await p.waitForTimeout(4000);
    const later = p.getByText('बाद में', { exact: true }); if (await later.count()) { await later.first().click(); await p.waitForTimeout(1000); }
    const s = p.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true }); if (staff && (await s.count())) { await s.first().click(); await p.waitForTimeout(3000); }
  };
  const over = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const fill = (p, label, v) => p.getByLabel(label).filter({ visible: true }).last().fill(v);
  const photo = (p) => tap(p, 'गैलरी से चुनें'); // the harness hands back a small real JPEG
  const bal = () => sql(`SELECT balance FROM wallets WHERE user_id=${cid}`);
  // the browser stand-in for <Image> cannot send the sign-in header, so the prescription picture itself is refused here (on a phone it can)
  const refused = [];
  for (const p of [a.page, b.page]) p.on('response', (r) => r.status() === 401 && refused.push(new URL(r.url()).pathname.replace(/[^/]+$/, '')));
  const last = (col) => sql(`SELECT ${col} FROM care_bookings WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
  const add = async (kind, name, price, more) => { await tap(b.page, 'सेवा जोड़ें'); await tap(b.page, kind); await fill(b.page, 'सेवा का नाम', name); await fill(b.page, 'दाम (₹)', price); await more(); };
  try {
    await login(b.page, rid, true);
    check(await see(b.page, 'अस्पताल की बुकिंग और सेवाएँ'), 'shop panel shows the hospital desk'); await tap(b.page, 'अस्पताल की बुकिंग और सेवाएँ'); check(await see(b.page, /अभी कोई सेवा नहीं लिखी/), 'opens on the list');
    await add('डॉक्टर को दिखाना', 'हड्डी के डॉक्टर को दिखाना', '300', async () => fill(b.page, 'डॉक्टर का नाम', 'डॉ. एस एन सिंह')); check((await over(b.page)) <= 0, 'service form fits 320'); await shot(b.page, dir, 'hosp-item'); await tap(b.page, 'सेव करें'); check(await see(b.page, 'दिख रही है'), 'listed'); await b.page.waitForTimeout(800);
    await tap(b.page, 'सेवा जोड़ें'); await tap(b.page, 'आईसीयू'); await fill(b.page, 'सेवा का नाम', 'आईसीयू बेड, ऑक्सीजन के साथ'); await fill(b.page, 'एक दिन का दाम (₹)', '2500'); await fill(b.page, /अभी कितने ख़ाली/, '1'); await tap(b.page, 'सेव करें'); await b.page.waitForTimeout(1500);
    await tap(b.page, 'समय और चार्ज'); await tap(b.page, 'एम्बुलेंस भेजते हैं'); await b.page.getByLabel('चार्ज (₹)').filter({ visible: true }).last().fill('800'); await tap(b.page, /दिन-रात 24 घंटे/); await fill(b.page, /अस्पताल के बारे में/, '20 बेड, ऑक्सीजन और रात में भी डॉक्टर'); check((await over(b.page)) <= 0, 'setup fits 320'); await shot(b.page, dir, 'hosp-setup'); await tap(b.page, 'सेव करें'); check(await see(b.page, 'सेव हो गया'), 'ambulance on'); await tap(b.page, 'बुकिंग');
    await login(a.page, cus);
    await a.page.getByRole('tab', { name: /होम/ }).or(a.page.getByLabel(/^होम/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1500);
    await a.page.getByLabel('अस्पताल', { exact: true }).filter({ visible: true }).last().click(); check(await see(a.page, 'माँ शारदा अस्पताल') && await see(a.page, /24 घंटे खुला · एम्बुलेंस/), 'hospital list'); check((await over(a.page)) <= 0, '360 fits'); await shot(a.page, dir, 'hosp-list');
    await a.page.getByText('माँ शारदा अस्पताल', { exact: true }).filter({ visible: true }).last().locator('xpath=ancestor::*[.//*[text()="सेवाएँ और दाम"]][1]').getByText('सेवाएँ और दाम', { exact: true }).click(); check(await see(a.page, 'आईसीयू बेड, ऑक्सीजन के साथ'), 'price list'); await a.page.getByText('चुनें', { exact: true }).filter({ visible: true }).last().click(); check(await see(a.page, /1 सेवा · ₹2500/), 'bag'); await shot(a.page, dir, 'hosp-one');
    await tap(a.page, 'आगे बढ़ें'); check(await see(a.page, 'अस्पताल कैसे जाएँगे'), 'booking form'); await tap(a.page, /एम्बुलेंस भेजें/); check(await see(a.page, /108 पर/), '108 said'); check(await see(a.page, 'अभी भेजें'), 'now'); await fill(a.page, 'कितने दिन के लिए', '2'); await fill(a.page, 'उम्र (साल)', '62'); await tap(a.page, 'पुरुष'); check(await see(a.page, '₹5800'), 'days × price + ambulance'); check((await over(a.page)) <= 0, 'form fits'); await shot(a.page, dir, 'hosp-form');
    await tap(a.page, 'बुकिंग बनाएँ'); check(await see(a.page, 'भुगतान बाकी'), 'booked'); await a.page.waitForTimeout(1500); await tap(a.page, /वॉलेट से दें/); check(await see(a.page, 'अस्पताल के जवाब का इंतज़ार'), 'paid'); check(bal() === '4200.00', 'whole amount first'); check(sql(`SELECT free_now FROM care_services WHERE type='ICU' AND seller_id IN (${shops})`) === '0', 'bed held'); await shot(a.page, dir, 'hosp-paid');
    check(await see(b.page, /अभी · /, 25000), 'the hospital sees NOW by itself'); await shot(b.page, dir, 'hosp-desk'); await tap(b.page, /अभी · /); await tap(b.page, 'गाड़ी निकल गई'); check(await see(b.page, 'गाड़ी रास्ते में'), 'left with one press'); check(await see(a.page, last('code'), 20000), 'code by itself'); await shot(a.page, dir, 'hosp-code');
    await fill(b.page, /4 अंक का कोड पूछें/, last('code')); await tap(b.page, 'हो गया'); check(await see(b.page, 'पूरी हुई'), 'complete by the code'); await photo(b.page); check(await see(b.page, 'काग़ज़ 1 खोलें'), 'discharge paper is up'); await shot(b.page, dir, 'hosp-done'); check(await see(a.page, 'काग़ज़ 1 खोलें', 20000), 'patient has it'); check(sql(`SELECT net FROM seller_ledger WHERE seller_id IN (${shops})`) === '5800.00', 'the hospital has earned');
    await a.page.goBack(); await a.page.waitForTimeout(1200); check(await see(a.page, /अभी ख़ाली नहीं/), 'the taken bed no longer shows as free'); await a.page.getByText('डॉक्टर को दिखाना', { exact: true }).filter({ visible: true }).first().click(); await a.page.waitForTimeout(1000); await tap(a.page, 'चुनें'); await tap(a.page, 'आगे बढ़ें'); await tap(a.page, /^ख़ुद आएँगे/); await tap(a.page, 'कल'); await a.page.waitForTimeout(1200); await tap(a.page, 'सुबह 11:00'); await fill(a.page, 'उम्र (साल)', '62'); await tap(a.page, 'पुरुष'); await tap(a.page, 'बुकिंग बनाएँ'); await a.page.waitForTimeout(1500); await tap(a.page, /वॉलेट से दें/); await a.page.waitForTimeout(2000); await tap(a.page, 'बुकिंग रद्द करें'); await fill(a.page, 'क्यों रद्द कर रहे हैं?', 'दूसरे दिन दिखाएँगे'); await tap(a.page, 'हाँ, रद्द करें'); check(await see(a.page, /₹300 वॉलेट में वापस/), 'OPD cancelled, all back');
    // the hospital does not send it: the admin does, from his phone
    sql(`INSERT INTO care_bookings (booking_no, customer_id, seller_id, how, is_now, needs_report, report_hours, slot_at, patient_name, patient_age, patient_sex, ship_village, items_total, trip_fee, total, amount_paid, code, status, paid_at) SELECT 'CB-20261227-9901', ${cid}, id, 'AMBULANCE', 1, 0, 0, NOW() - INTERVAL 7 MINUTE, 'सावित्री', 58, 'F', 'सुवंसा', 300, 800, 1100, 1100, '4417', 'BOOKED', NOW() - INTERVAL 7 MINUTE FROM sellers WHERE user_id=${r}`);
    await b.browser.close();
    const c = await openApp(); await login(c.page, adm, true); await c.page.getByRole('tab', { name: /Menu|मेनू/ }).or(c.page.getByRole('link', { name: /Menu|मेनू/ })).first().click(); await tap(c.page, 'Test centres and hospitals'); check(await see(c.page, 'CB-20261227-9901'), 'admin: bookings');
    for (let i = 0; i < 20 && sql(`SELECT COUNT(*) FROM escalations WHERE kind='CARE_GO'`) === '0'; i++) await c.page.waitForTimeout(2000); check(sql(`SELECT COUNT(*) FROM escalations WHERE kind='CARE_GO'`) === '1', 'the clock told the admin by itself');
    await tap(c.page, 'Late'); await c.page.waitForTimeout(1500); await c.page.getByText('Open', { exact: true }).filter({ visible: true }).first().click(); await fill(c.page, 'Reason (both sides see it)', 'सुवंसा से गाड़ी निकली है, 10 मिनट'); await shot(c.page, dir, 'hosp-admin'); await tap(c.page, 'I have sent a vehicle'); await c.page.waitForTimeout(1500); check(sql(`SELECT status FROM care_bookings WHERE booking_no='CB-20261227-9901'`) === 'COMING', 'admin sent one'); await tap(c.page, 'Centres'); check(await see(c.page, /Ambulance ₹/), 'admin: ambulance charge'); await shot(c.page, dir, 'hosp-admin2'); a.errors.push(...c.errors); await c.browser.close();
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(a.page, dir, 'hosp-err-a').catch(() => {}); await shot(b.page, dir, 'hosp-err-b').catch(() => {}); }
  back();
  const errors = [...a.errors, ...b.errors].filter((e) => !(/401/.test(e) && refused.length && refused.every((u) => /^\/v1\/files\/(rx|care-report)\/$/.test(u))));
  check(!errors.length, `no page errors ${errors.slice(0, 2)} ${refused.slice(0, 2)}`);
  await a.browser.close();
  await b.browser.close().catch(() => {});
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
