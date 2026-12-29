// App flow (v2 P14e, C195–C197): a worker lists a job on his phone → the customer books it, pays, more work is asked and paid → code → done;
// then the admin's Services screen. Sandbox only: the test rider is a worker for this run and goes back afterwards.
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
  const back = () => sql(`UPDATE users SET role='DELIVERY_BOY', name='${was}' WHERE id=${r}; DELETE FROM work_ads WHERE worker_id=${r}; DELETE FROM worker_profiles WHERE user_id=${r}; DELETE FROM kyc_documents WHERE user_id=${r} AND kind='AADHAAR'; DELETE FROM partner_applications WHERE user_id=${r}`);
  back();
  sql(`UPDATE settings SET value='1' WHERE \`key\` IN ('feature_work_booking_enabled','feature_support_chat_enabled'); UPDATE wallets SET balance=5000 WHERE user_id=${cid}; UPDATE deals SET status='CANCELLED' WHERE customer_id=${cid} AND status IN ('TALK','AGREED','PAID'); UPDATE users SET role='WORKER', name='राजेश कुमार' WHERE id=${r}`);
  sql(`INSERT INTO kyc_documents (user_id, kind, doc_no, file_path, file_mime, file_size, status) VALUES (${r}, 'AADHAAR', '4381', 'x', 'image/jpeg', 1, 'ACCEPTED'); INSERT INTO partner_applications (user_id, requested_role, full_name, village_text, status, ip_address) VALUES (${r}, 'WORKER', 'राजेश कुमार', 'पटहटिया कला', 'APPROVED', '127.0.0.1')`);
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
  const pin = async (p, i, at) => {
    await p.getByText(/^(नक्शे पर चुनें|जगह लग गई — बदलें)$/).filter({ visible: true }).nth(i).click();
    await p.getByText('Google Maps का लिंक है?', { exact: true }).filter({ visible: true }).last().click();
    await p.getByLabel(/Google Maps का लिंक चिपकाएँ/).fill(`https://www.google.com/maps?q=${at}`); await tap(p, 'लगाएँ'); await p.waitForTimeout(1000); await tap(p, 'यही सही जगह है'); await p.waitForTimeout(500);
  };
  try {
    await login(b.page, rid, true);
    check(await see(b.page, 'मेरे काम (ग्राहक को दिखते हैं)'), 'worker panel'); await tap(b.page, 'नया काम जोड़ें'); await b.page.waitForTimeout(500);
    await tap(b.page, 'लेबर / बेलदार'); await b.page.getByLabel('काम का नाम').fill('ईंट-बालू की ढुलाई'); await b.page.getByLabel('दाम (₹)').fill('450'); await tap(b.page, 'एक दिन का'); await b.page.getByLabel(/और जानकारी/).fill('सुबह 8 से शाम 5'); await shot(b.page, dir, 'work-form'); check((await over(b.page)) <= 0, '320 form fits');
    await tap(b.page, 'सेव करें'); check(await see(b.page, 'आज अपडेट'), 'listed'); await shot(b.page, dir, 'work-mine');
    await login(a.page, cus);
    await a.page.getByRole('tab', { name: /होम/ }).or(a.page.getByLabel(/^होम/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1500);
    await a.page.getByLabel('मिस्त्री-मज़दूर', { exact: true }).filter({ visible: true }).last().click();
    check(await see(a.page, 'मकान बनाना'), 'kinds of work'); await shot(a.page, dir, 'work-kinds'); check((await over(a.page)) <= 0, '360 fits');
    await tap(a.page, 'लेबर / बेलदार'); check(await see(a.page, 'ईंट-बालू की ढुलाई'), 'people'); check(!(await a.page.getByText('राजेश कुमार').count()), 'first name only'); await shot(a.page, dir, 'work-people');
    await a.page.getByText('बुक करें', { exact: true }).filter({ visible: true }).first().click(); await a.page.waitForTimeout(800);
    await pin(a.page, 0, '25.7421000,81.9543000'); await a.page.getByLabel('काम की जगह').fill('शिवमूर्ति का घर, सुवंसा'); await a.page.getByLabel('कितने दिन +').click(); check(await see(a.page, 'कुल ₹900'), 'two days = 900'); await shot(a.page, dir, 'work-book');
    await tap(a.page, 'आगे बढ़ें और भुगतान करें'); check(await see(a.page, 'दाम तय हो गया — अब भुगतान करें'), 'straight to payment'); await a.page.waitForTimeout(1000); await tap(a.page, /^वॉलेट से दें/); check(await see(a.page, 'बुकिंग पक्की'), 'booked');
    const code = sql(`SELECT start_otp FROM deals WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`); check(await see(a.page, code), 'code shown'); await shot(a.page, dir, 'work-booked');
    await b.page.getByText(/ईंट-बालू की ढुलाई · /).filter({ visible: true }).first().click({ timeout: 25000 }); check(await see(b.page, /शिवमूर्ति का घर/), 'worker: his booking'); await tap(b.page, 'काम शुरू'); check(await see(b.page, 'काम चल रहा है'), 'started');
    await tap(b.page, /और काम निकला/); await b.page.getByLabel(/कितने रुपये और/).fill('100'); await b.page.getByLabel('किस काम के').fill('पीछे वाली नाली भी साफ़ करनी है'); await tap(b.page, 'ग्राहक से माँगें'); check(await see(b.page, 'जवाब बाकी'), 'asked'); await shot(b.page, dir, 'work-extra');
    check(await see(a.page, 'और काम के ₹100 माँगे हैं'), 'customer sees it by itself'); await a.page.waitForTimeout(800); await shot(a.page, dir, 'work-extra-pay'); await tap(a.page, /^वॉलेट से दें/); check(await see(a.page, 'मिल गए'), 'paid');
    await b.page.getByLabel(/ग्राहक का कोड/).fill(code); await tap(b.page, 'काम पूरा'); check(await see(b.page, 'पूरी हुई'), 'done');
    check(sql(`SELECT CONCAT(status,'|',amount_paid,'|',provider_share) FROM deals WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`) === 'DONE|1000.00|1000.00', 'DB');
    await b.browser.close();
    const c = await openApp(); await login(c.page, adm, true); await c.page.getByRole('tab', { name: /Menu|मेनू/ }).or(c.page.getByRole('link', { name: /Menu|मेनू/ })).first().click(); await tap(c.page, 'Services'); check(await see(c.page, /राजेश कुमार · पटहटिया कला/), 'admin: workers'); await c.page.getByText('Papers', { exact: true }).filter({ visible: true }).first().click(); check(await see(c.page, /Aadhaar.* · ends/i), 'papers with number'); await tap(c.page, 'Kinds of work'); check(await see(c.page, /भूसा ढोना/), 'admin: kinds'); await shot(c.page, dir, 'work-admin'); await c.browser.close();
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(a.page, dir, 'work-err-a').catch(() => {}); await shot(b.page, dir, 'work-err-b').catch(() => {}); }
  back();
  check(!a.errors.length && !b.errors.length, `no page errors ${[...a.errors, ...b.errors].slice(0, 2)}`);
  await a.browser.close();
  await b.browser.close().catch(() => {});
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
