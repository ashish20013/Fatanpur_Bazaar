// App flow (v2 P14g, C203–C207): a medical store on one phone, a customer on the other — list → order with a prescription → paid → batch and expiry →
// code → return; then a prescription → first store takes it → bill → paid; then the admin's screen. Sandbox only: the second test customer is the store for this run.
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
  const back = () => sql(`DELETE FROM med_trips WHERE order_id IN (SELECT id FROM med_orders WHERE customer_id=${cid}); DELETE i FROM med_return_items i JOIN med_returns x ON x.id=i.return_id WHERE x.customer_id=${cid}; DELETE FROM med_returns WHERE customer_id=${cid}; DELETE i FROM med_order_items i JOIN med_orders o ON o.id=i.order_id WHERE o.customer_id=${cid}; DELETE FROM med_orders WHERE customer_id=${cid}; DELETE FROM med_items WHERE seller_id IN (${shops}); DELETE FROM med_stores WHERE seller_id IN (${shops}); DELETE FROM seller_ledger WHERE seller_id IN (${shops}); DELETE FROM sellers WHERE user_id=${r}; UPDATE users SET role='DELIVERY_BOY', name='${was}' WHERE id=${r}`);
  back();
  // here the store brings it itself; our rider's way is flow-live. Only this store's medicines are on sale.
  sql(`UPDATE med_items SET is_on=0, status='REJECTED'; UPDATE settings SET value='STORE' WHERE \`key\`='med_delivery_by'; UPDATE settings SET value='1' WHERE \`key\` IN ('feature_medstore_enabled','feature_medstore_app_enabled','feature_support_chat_enabled'); UPDATE wallets SET balance=1500 WHERE user_id=${cid}; UPDATE users SET role='SELLER', name='रामसजीवन गुप्ता' WHERE id=${r}; INSERT INTO sellers (user_id, name, slug, address, commission_pct) VALUES (${r}, 'जनता मेडिकल स्टोर', 'med-flow-${r}', 'रानीगंज बाज़ार, थाने के सामने', 0)`);
  sql(`INSERT INTO med_stores (seller_id, licence_no, licence_till, pharmacist, pharmacist_reg) SELECT id, 'UP72/20B/2024/118', CURDATE() + INTERVAL 400 DAY, 'दिनेश तिवारी', '45871' FROM sellers WHERE user_id=${r}`);
  const Y = String(new Date().getFullYear() + 1);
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
  try {
    await login(b.page, rid, true);
    check(await see(b.page, 'दवा के ऑर्डर और सूची'), 'shop panel shows the medicine desk'); await tap(b.page, 'दवा के ऑर्डर और सूची'); await tap(b.page, /^मेरी दवाएँ/); await tap(b.page, 'दवा जोड़ें');
    await fill(b.page, 'दवा का नाम', 'Azithral 500'); await fill(b.page, 'साल्ट (पैक पर लिखा)', 'Azithromycin 500mg'); await fill(b.page, 'कंपनी', 'Alembic'); await fill(b.page, 'पैक (जैसे 10 गोली)', '5 गोली'); await fill(b.page, 'दाम (₹)', '118.50'); await fill(b.page, 'कितने पैक हैं', '20'); await fill(b.page, 'एक्सपायरी (महीना/साल)', '08' + Y);
    check((await over(b.page)) <= 0, 'medicine form fits 320'); await tap(b.page, /यह दवा असली/); await shot(b.page, dir, 'med-item'); await tap(b.page, 'सूची में रखें'); check(await see(b.page, 'दिख रही है'), 'listed'); await tap(b.page, 'ऑर्डर');
    await login(a.page, cus);
    await a.page.getByRole('tab', { name: /होम/ }).or(a.page.getByLabel(/^होम/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1500);
    await a.page.getByLabel('मेडिकल स्टोर', { exact: true }).filter({ visible: true }).last().click(); check(await see(a.page, 'Azithral 500'), 'customer sees it'); await tap(a.page, 'जोड़ें'); check(await see(a.page, /1 दवा · ₹118.50/), 'bag'); check((await over(a.page)) <= 0, '360 fits'); await shot(a.page, dir, 'med-list');
    await tap(a.page, 'आगे बढ़ें'); check(await see(a.page, '₹138.50'), 'total with delivery'); await photo(a.page); check(await see(a.page, /फ़ोटो आ गई/), 'prescription'); await shot(a.page, dir, 'med-send'); await tap(a.page, 'ऑर्डर बनाएँ'); check(await see(a.page, 'भुगतान बाकी'), 'bill'); await a.page.waitForTimeout(1500); await tap(a.page, /वॉलेट से दें/); check(await see(a.page, 'दुकान के जवाब का इंतज़ार'), 'paid'); check(bal() === '1361.50', 'whole amount first'); await shot(a.page, dir, 'med-paid');
    check(await see(b.page, 'नया ऑर्डर', 25000), 'store sees it by itself'); await tap(b.page, 'नया ऑर्डर'); check(await see(b.page, 'ऑर्डर लें'), 'store opens it'); await tap(b.page, 'पर्ची देखें'); await b.page.waitForTimeout(1500); await shot(b.page, dir, 'med-store-order'); await tap(b.page, /मैंने पर्ची देख ली/); await tap(b.page, 'ऑर्डर लें');
    check(await see(b.page, 'पैक पर लिखा बैच और एक्सपायरी भरें'), 'pack'); await fill(b.page, 'बैच नंबर', 'az-2291'); await fill(b.page, 'एक्सपायरी (महीना/साल)', '08' + Y); await tap(b.page, /मैंने हर पैक ख़ुद जाँचा/); await shot(b.page, dir, 'med-pack'); await tap(b.page, 'दवा भेज दी'); await b.page.waitForTimeout(1500);
    const code = sql(`SELECT delivery_otp FROM med_orders WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`); check(await see(a.page, code), 'code by itself'); check(await see(a.page, /बैच AZ-2291/), 'batch on the bill'); await shot(a.page, dir, 'med-code');
    await fill(b.page, 'दवा हाथ में देकर कोड पूछें', code); await tap(b.page, 'पहुँचा दी'); check(await see(b.page, 'पहुँच गई'), 'delivered');
    check(await see(a.page, 'वापसी / बदली'), 'return offered'); await tap(a.page, 'वापसी / बदली'); await a.page.getByLabel('बढ़ाएँ: Azithral 500').filter({ visible: true }).last().click(); await tap(a.page, 'ग़लत दवा आई'); await shot(a.page, dir, 'med-return'); await tap(a.page, 'दुकान को भेजें'); await tap(b.page, 'वापसी मानें').catch(() => {}); check(await see(b.page, /दवा वापस मिल गई/), 'store accepts'); await tap(b.page, /दवा वापस मिल गई/); await b.page.waitForTimeout(1500); check(bal() === '1480.00', 'goods money back');
    // a prescription
    await a.page.goBack(); await a.page.waitForTimeout(800); await tap(a.page, 'पर्ची भेजें'); await photo(a.page); check(await see(a.page, /फ़ोटो आ गई/), 'photo'); await tap(a.page, /मेरी पर्ची की फ़ोटो देख सकती/); await shot(a.page, dir, 'med-parchi'); await tap(a.page, 'दुकानों को भेजें'); check(await see(a.page, 'दुकान ढूँढ रहे हैं'), 'looking for a store');
    await b.page.goBack(); check(await see(b.page, 'नई पर्ची', 25000), 'store: new prescription'); await tap(b.page, 'नई पर्ची'); await tap(b.page, 'मैं दूँगा'); check(await see(b.page, 'बिल बनाइए'), 'taken'); await tap(b.page, 'अपनी सूची से चुनें'); await tap(b.page, 'Azithral 500 · 5 गोली'); await shot(b.page, dir, 'med-bill-form'); await tap(b.page, /का बिल भेजें/); check(await see(b.page, /बिल भेज दिया/), 'bill sent');
    check(await see(a.page, 'भुगतान करें'), 'customer gets the bill'); await a.page.waitForTimeout(1500); await tap(a.page, /वॉलेट से दें/); check(await see(a.page, 'दवा पैक हो रही है'), 'paid → packing');
    check(sql(`SELECT GROUP_CONCAT(CONCAT(kind,':',status) ORDER BY id) FROM med_orders WHERE customer_id=${cid}`) === 'LIST:DELIVERED,PARCHI:ACCEPTED', 'DB');
    await b.browser.close();
    const c = await openApp(); await login(c.page, adm, true); await c.page.getByRole('tab', { name: /Menu|मेनू/ }).or(c.page.getByRole('link', { name: /Menu|मेनू/ })).first().click(); await tap(c.page, 'Medical stores'); check(await see(c.page, 'Being packed'), 'admin: orders'); await shot(c.page, dir, 'med-admin'); await tap(c.page, 'Stores'); check(await see(c.page, /UP72\/20B\/2024\/118/), 'admin: stores'); a.errors.push(...c.errors); await c.browser.close();
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(a.page, dir, 'med-err-a').catch(() => {}); await shot(b.page, dir, 'med-err-b').catch(() => {}); }
  back();
  const errors = [...a.errors, ...b.errors].filter((e) => !(/401/.test(e) && refused.length && refused.every((u) => u === '/v1/files/rx/')));
  check(!errors.length, `no page errors ${errors.slice(0, 2)} ${refused.slice(0, 2)}`);
  await a.browser.close();
  await b.browser.close().catch(() => {});
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
