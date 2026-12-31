// App flow (v2 P14d, C192): two phones — the customer picks a vehicle, sends a price; the rider asks for more; yes → wallet → code → finish.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_CUSTOMER_PHONE: cus, FB_RIDER_PHONE: rid, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}' LIMIT 1`);
  const r = sql(`SELECT id FROM users WHERE phone LIKE '%${rid}' LIMIT 1`);
  sql(`UPDATE wallets SET balance=6000 WHERE user_id=${cid}; UPDATE deals SET status='CANCELLED' WHERE customer_id=${cid} AND status IN ('TALK','AGREED'); UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'F') WHERE status='APPROVED' OR rider_id=${r} OR reg_no='UP72BR4471'; UPDATE users SET name='राकेश पटेल' WHERE id=${r}`);
  sql(`INSERT INTO ride_vehicles (rider_id, kind, reg_no, model, colour, seats, status) VALUES (${r}, 'BOLERO', 'UP72BR4471', 'Bolero B6 (O)', 'सफ़ेद', 7, 'APPROVED')`);
  const vid = sql("SELECT id FROM ride_vehicles WHERE reg_no='UP72BR4471'");
  for (const k of ['RC', 'INSURANCE', 'LICENCE', 'PERMIT', 'PAN', 'AADHAAR']) sql(`INSERT INTO ride_vehicle_docs (vehicle_id, rider_id, kind, file_path, file_mime, file_size, status) VALUES (${vid}, ${r}, '${k}', 'x', 'image/jpeg', 1, 'ACCEPTED')`);
  sql(`UPDATE settings SET value='1' WHERE \`key\` IN ('feature_rides_enabled','feature_rides_app_enabled')`);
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
    await p.waitForTimeout(1500);
    // a Google link is only taken while the Google map is on; here the map itself is moved
    if (!(await p.getByText('Google Maps का लिंक है?', { exact: true }).filter({ visible: true }).count())) {
      const { width: x, height: y } = p.viewportSize();
      await p.mouse.move(x / 2, y / 2); await p.mouse.down(); await p.mouse.move(x / 2 - 60 - i * 60, y / 2 + 60 + i * 60, { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(700);
      await tap(p, 'यही सही जगह है'); await p.waitForTimeout(500); return;
    }
    await p.getByText('Google Maps का लिंक है?', { exact: true }).filter({ visible: true }).last().click();
    await p.getByLabel(/Google Maps का लिंक चिपकाएँ/).fill(`https://www.google.com/maps?q=${at}`); await tap(p, 'लगाएँ'); await p.waitForTimeout(1000); await tap(p, 'यही सही जगह है'); await p.waitForTimeout(500);
  };
  try {
    await login(a.page, cus); await login(b.page, rid, true);
    await a.page.getByRole('tab', { name: /होम/ }).or(a.page.getByLabel(/^होम/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1000);
    await a.page.getByLabel('सवारी', { exact: true }).filter({ visible: true }).last().click();
    check(await see(a.page, 'आगे के लिए गाड़ी बुक करें'), 'list under the instant ride'); await shot(a.page, dir, 'deal-list');
    await tap(a.page, 'बात करें और दाम तय करें');
    check(await see(a.page, 'दाम और समय'), 'room opens');
    await pin(a.page, 0, '25.7421000,81.9543000'); await pin(a.page, 1, '25.4458000,81.8290000');
    await a.page.getByRole('textbox', { name: 'कहाँ से' }).fill('रामलाल यादव का घर, सुवंसा'); await a.page.getByLabel('कहाँ तक').fill('प्रयागराज जंक्शन, सिविल लाइन वाला गेट');
    await tap(a.page, 'सुबह 6:00'); await a.page.getByLabel('बाद में').click(); check(await see(a.page, 'सुबह 6:15'), 'time in 15-minute steps');
    await a.page.getByLabel(/कुल दाम/).fill('1500'); await shot(a.page, dir, 'deal-form'); check((await over(a.page)) <= 0, '360 fits');
    await tap(a.page, 'भेजें'); check(await see(a.page, /आपने यह भेजा है/), 'offer sent');
    await tap(b.page, 'सवारी'); check(await see(b.page, 'आगे की बुकिंग'), 'rider: on his ride page');
    await b.page.getByText(/बोलेरो · .*₹1500/).filter({ visible: true }).first().click(); check(await see(b.page, /सामने वाले ने यह भेजा है/), 'rider sees it'); await shot(b.page, dir, 'deal-rider'); check((await over(b.page)) <= 0, '320 fits');
    await tap(b.page, 'दूसरा दाम / समय भेजें'); await b.page.getByLabel(/कुल दाम/).fill('1800'); await tap(b.page, 'भेजें'); check(await see(b.page, /आपने यह भेजा है/), 'rider asks 1800');
    check(await see(a.page, 'मंज़ूर है · ₹1800'), 'customer sees 1800 by itself'); await tap(a.page, 'मंज़ूर है · ₹1800');
    check(await see(a.page, 'दाम तय हो गया — अब भुगतान करें'), 'pay now'); await a.page.waitForTimeout(1000); await tap(a.page, /^वॉलेट से दें/);
    check(await see(a.page, 'बुकिंग पक्की') && await see(a.page, /UP72BR4471/), 'booked, number shown'); await shot(a.page, dir, 'deal-booked');
    const code = sql(`SELECT start_otp FROM deals WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`); check(await see(a.page, code), 'code shown');
    await b.page.getByLabel(/ग्राहक का कोड/).fill(code); await tap(b.page, 'सवारी शुरू'); check(await see(b.page, 'सवारी पूरी'), 'started'); await tap(b.page, 'सवारी पूरी'); check(await see(b.page, 'पूरी हुई'), 'finished');
    check(sql(`SELECT CONCAT(status,'|',price) FROM deals WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`) === 'DONE|1800.00', 'DB');
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(a.page, dir, 'deal-err-a'); await shot(b.page, dir, 'deal-err-b'); }
  check(!a.errors.length && !b.errors.length, `no page errors ${[...a.errors, ...b.errors].slice(0, 2)}`);
  await a.browser.close(); await b.browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
