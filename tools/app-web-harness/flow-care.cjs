// App flow (v2 P14h, C211–C216): a test centre on one phone, a customer on the other — list → time → sample at home → paid → set out → code → report →
// money; then an ultrasound with the vehicle, cancelled; then the admin's screen. Sandbox only: the test rider is the centre for this run.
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
  const back = () => sql(`DELETE FROM care_reports WHERE booking_id IN (${mine}); DELETE FROM care_booking_items WHERE booking_id IN (${mine}); DELETE FROM care_bookings WHERE customer_id=${cid}; DELETE FROM care_services WHERE seller_id IN (${shops}); DELETE FROM care_centres WHERE seller_id IN (${shops}); DELETE FROM seller_ledger WHERE seller_id IN (${shops}); DELETE FROM sellers WHERE user_id=${r}; UPDATE users SET role='DELIVERY_BOY', name='${was}' WHERE id=${r}`);
  back();
  sql(`UPDATE settings SET value='1' WHERE \`key\` IN ('feature_labs_enabled','feature_labs_app_enabled','feature_doctor_enabled','feature_support_chat_enabled'); UPDATE wallets SET balance=3000 WHERE user_id=${cid}; UPDATE users SET role='SELLER', name='ओमप्रकाश पटेल' WHERE id=${r}; INSERT INTO sellers (user_id, name, slug, address, commission_pct) VALUES (${r}, 'पटेल डायग्नोस्टिक सेंटर', 'lab-flow-${r}', 'स्टेशन रोड, बैंक के बगल में', 0)`);
  sql(`INSERT INTO care_centres (seller_id, kind, reg_no, reg_till, doctor, doctor_reg, types) SELECT id, 'DIAGNOSTIC', 'CMO/PBH/2025/212', CURDATE() + INTERVAL 400 DAY, 'डॉ. राकेश मिश्रा', 'UPMC45123', 'LAB,XRAY,ULTRASOUND' FROM sellers WHERE user_id=${r}`);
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
  const add = async (kind, name, price, hours, home) => { await tap(b.page, 'जाँच जोड़ें'); await tap(b.page, kind); await fill(b.page, 'जाँच का नाम', name); await fill(b.page, 'दाम (₹)', price); await fill(b.page, 'रिपोर्ट कितने घंटे में', hours); if (home) await tap(b.page, 'घर पर हो सकती है'); };
  try {
    await login(b.page, rid, true);
    check(await see(b.page, 'जाँच की बुकिंग और सूची'), 'shop panel shows the test desk'); await tap(b.page, 'जाँच की बुकिंग और सूची'); check(await see(b.page, /अभी कोई जाँच नहीं जोड़ी/), 'opens on the list');
    await add('ख़ून-पेशाब', 'CBC (ख़ून की पूरी जाँच)', '250', '6', true); check((await over(b.page)) <= 0, 'test form fits 320'); await shot(b.page, dir, 'care-item'); await tap(b.page, 'सेव करें'); check(await see(b.page, 'दिख रही है'), 'listed'); await b.page.waitForTimeout(800); await add('अल्ट्रासाउंड', 'पेट का अल्ट्रासाउंड', '800', '2'); await tap(b.page, 'सेव करें'); await b.page.waitForTimeout(1500);
    await tap(b.page, 'समय और चार्ज'); await tap(b.page, 'घर जाकर सैंपल लेते हैं'); await fill(b.page, 'चार्ज (₹)', '50'); await tap(b.page, 'मरीज़ को घर से लाते और छोड़ते हैं'); await b.page.getByLabel('चार्ज (₹)').filter({ visible: true }).last().fill('200'); check((await over(b.page)) <= 0, 'setup fits 320'); await shot(b.page, dir, 'care-setup'); await tap(b.page, 'सेव करें'); check(await see(b.page, 'सेव हो गया'), 'charges saved'); await tap(b.page, 'बुकिंग');
    await login(a.page, cus);
    await a.page.getByRole('tab', { name: /होम/ }).or(a.page.getByLabel(/^होम/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1500);
    await a.page.getByLabel('जाँच केंद्र', { exact: true }).filter({ visible: true }).last().click(); check(await see(a.page, 'CBC (ख़ून की पूरी जाँच)'), 'customer sees it'); await a.page.getByText('चुनें', { exact: true }).filter({ visible: true }).first().click(); check(await see(a.page, /1 जाँच · ₹250/), 'bag'); check((await over(a.page)) <= 0, '360 fits'); await shot(a.page, dir, 'care-list');
    await tap(a.page, 'आगे बढ़ें'); check(await see(a.page, 'जाँच कैसे करानी है'), 'booking form'); await tap(a.page, 'कल'); await a.page.waitForTimeout(1200); await tap(a.page, 'सुबह 9:30'); await fill(a.page, 'उम्र (साल)', '46'); await tap(a.page, 'महिला'); check(await see(a.page, '₹300'), 'total with the trip'); await shot(a.page, dir, 'care-form'); await tap(a.page, 'बुकिंग बनाएँ'); check(await see(a.page, 'भुगतान बाकी'), 'booked'); await a.page.waitForTimeout(1500); await tap(a.page, /वॉलेट से दें/); check(await see(a.page, 'केंद्र के जवाब का इंतज़ार'), 'paid'); check(bal() === '2700.00', 'whole amount first'); await shot(a.page, dir, 'care-paid');
    check(await see(b.page, 'नई बुकिंग', 25000), 'centre sees it by itself'); await tap(b.page, 'नई बुकिंग'); await tap(b.page, 'बुकिंग लें'); check(await see(b.page, 'सैंपल लेने निकल गए'), 'taken'); await shot(b.page, dir, 'care-desk'); sql(`UPDATE care_bookings SET slot_at=NOW()+INTERVAL 20 MINUTE WHERE customer_id=${cid}`); await tap(b.page, 'सैंपल लेने निकल गए'); check(await see(b.page, 'जाँच हो गई'), 'on the way');
    check(await see(a.page, last('code'), 20000), 'code by itself'); await shot(a.page, dir, 'care-code'); await fill(b.page, /4 अंक का कोड पूछें/, last('code')); await tap(b.page, 'जाँच हो गई'); check(await see(b.page, 'रिपोर्ट डालनी है'), 'test done'); await photo(b.page); check(await see(b.page, 'रिपोर्ट 1 खोलें'), 'report file is up'); await shot(b.page, dir, 'care-report'); await tap(b.page, 'पूरी रिपोर्ट भेज दी'); check(await see(b.page, 'पूरी हुई'), 'complete');
    check(await see(a.page, 'रिपोर्ट आ गई', 20000), 'customer gets the report'); await tap(a.page, 'रिपोर्ट 1 खोलें'); await a.page.waitForTimeout(1200); await shot(a.page, dir, 'care-done'); check(sql(`SELECT net FROM seller_ledger WHERE seller_id IN (${shops})`) === '300.00', 'the centre has earned');
    // ultrasound with the vehicle
    await a.page.goBack(); await a.page.waitForTimeout(1000); await a.page.getByText(/अल्ट्रासाउंड/).filter({ visible: true }).last().locator('xpath=ancestor::*[.//*[text()="चुनें"]][1]').getByText('चुनें', { exact: true }).click(); await tap(a.page, 'आगे बढ़ें'); check(await see(a.page, /घर से ले जाएँ और वापस छोड़ें/) && !(await a.page.getByText(/घर आकर सैंपल ले जाएँ/).filter({ visible: true }).count()), 'an ultrasound is never at home'); await tap(a.page, /घर से ले जाएँ और वापस छोड़ें/); await tap(a.page, 'कल'); await a.page.waitForTimeout(1200); await tap(a.page, 'सुबह 11:00'); await fill(a.page, 'उम्र (साल)', '46'); await tap(a.page, 'महिला'); await photo(a.page); check(await see(a.page, /फ़ोटो आ गई/), 'prescription'); await tap(a.page, /लिंग जाँचना या पूछना अपराध/); await shot(a.page, dir, 'care-usg'); await tap(a.page, 'बुकिंग बनाएँ'); check(await see(a.page, /भुगतान करें · ₹1000/), 'with the vehicle'); await a.page.waitForTimeout(1200); await tap(a.page, /वॉलेट से दें/); await a.page.waitForTimeout(2000); await tap(a.page, 'बुकिंग रद्द करें'); await fill(a.page, 'क्यों रद्द कर रहे हैं?', 'दूसरे दिन कराएँगे'); await tap(a.page, 'हाँ, रद्द करें'); check(await see(a.page, /₹1000 वॉलेट में वापस/), 'cancelled, all back'); check(bal() === '2700.00', 'wallet whole again');
    await b.browser.close();
    const c = await openApp(); await login(c.page, adm, true); await c.page.getByRole('tab', { name: /Menu|मेनू/ }).or(c.page.getByRole('link', { name: /Menu|मेनू/ })).first().click(); await tap(c.page, 'Test centres and hospitals'); check(await see(c.page, 'Report delivered'), 'admin: bookings'); await shot(c.page, dir, 'care-admin'); await tap(c.page, 'Centres'); check(await see(c.page, /CMO\/PBH\/2025\/212/), 'admin: centres'); await c.page.getByLabel('Sample at home ₹').filter({ visible: true }).last().fill('40'); await tap(c.page, 'Save charges'); await c.page.waitForTimeout(1500); await shot(c.page, dir, 'care-admin2'); check(sql('SELECT COUNT(*) FROM care_centres WHERE home_fee=40') !== '0', 'admin changed a charge'); a.errors.push(...c.errors); await c.browser.close();
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(a.page, dir, 'care-err-a').catch(() => {}); await shot(b.page, dir, 'care-err-b').catch(() => {}); }
  back();
  const errors = [...a.errors, ...b.errors].filter((e) => !(/401/.test(e) && refused.length && refused.every((u) => /^\/v1\/files\/(rx|care-report)\/$/.test(u))));
  check(!errors.length, `no page errors ${errors.slice(0, 2)} ${refused.slice(0, 2)}`);
  await a.browser.close();
  await b.browser.close().catch(() => {});
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
