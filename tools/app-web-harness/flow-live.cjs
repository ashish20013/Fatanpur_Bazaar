// App flow (C245–C247): two phones. The customer moves the pin with one and two fingers; the rider takes an order and then a medicine
// parcel, and the customer follows him on the map, to the last digit. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const API = process.env.FB_API_LOCAL;
const { FB_CUSTOMER_PHONE: cus, FB_RIDER_PHONE: rid, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const clear = () => sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
const call = async (path, token, body) => { const j = await (await fetch(`${API}/v1${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-idempotency-key': require('node:crypto').randomUUID(), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json(); if (!j.ok) throw new Error(`${path} ${JSON.stringify(j.error)}`); return j.data; };
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const [cid, r] = [cus, rid].map((p) => sql(`SELECT id FROM users WHERE phone LIKE '%${p}' LIMIT 1`));
  const HOME = ['25.7411112', '81.9522223'], SHOP = ['25.7452346', '81.9581235'];
  sql(`UPDATE settings SET value='1' WHERE \`key\` IN ('feature_medstore_enabled','feature_medstore_app_enabled','feature_support_chat_enabled'); UPDATE settings SET value='RIDER' WHERE \`key\`='med_delivery_by'`);
  sql(`UPDATE delivery_assignments SET status='CANCELLED' WHERE rider_id=${r} AND status IN ('OFFERED','ACCEPTED','PICKED_UP'); UPDATE orders SET status='CANCELLED' WHERE status IN ('CONFIRMED','PREPARING','READY_FOR_PICKUP','ASSIGNED','PICKED_UP','OUT_FOR_DELIVERY'); UPDATE rides SET status='CANCELLED' WHERE rider_id=${r} AND status IN ('ACCEPTED','ARRIVED','STARTED'); UPDATE med_trips SET status='CANCELLED' WHERE status IN ('SEARCHING','TAKEN','PICKED'); UPDATE staff_profiles SET is_available=0; UPDATE staff_profiles SET is_available=1, ride_only=0 WHERE user_id=${r}; UPDATE wallets SET balance=3000 WHERE user_id=${cid}`);
  const v = sql('SELECT id FROM villages WHERE is_active=1 LIMIT 1');
  sql(`UPDATE addresses SET is_default=0 WHERE user_id=${cid}; INSERT INTO addresses (user_id, label, receiver_name, phone, line1, village_id, latitude, longitude, pin_source, is_serviceable, is_default) VALUES (${cid}, 'Ghar', 'सावित्री देवी', '91${cus}', 'रामलाल का घर', ${v}, ${HOME[0]}, ${HOME[1]}, 'MAP_PIN', 1, 1)`);
  const addr = Number(sql(`SELECT MAX(id) FROM addresses WHERE user_id=${cid}`));
  clear(); await call('/auth/otp/send', null, { phone: cus }); const ct = (await call('/auth/otp/verify', null, { phone: cus, otp })).accessToken;
  const item = Number(sql("SELECT id FROM products WHERE is_available=1 AND prescription_required=0 AND stock_qty>5 AND price BETWEEN 30 AND 400 ORDER BY id LIMIT 1"));
  const placed = await call('/orders', ct, { addressId: addr, items: [{ productId: item, quantity: 5 }], paymentMethod: 'COD', useWallet: true, locationConfirmed: true }); const no = placed.orderNumber; clear();

  const a = await openApp(); const b = await openApp({ gps: { lat: 25.7461111, lng: 81.9591111, accuracy: 9 } });
  const see = (p, t, ms = 14000) => p.getByText(t).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (p, t) => p.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).last().click();
  const pin = (p, kind, at, ms = 20000) => p.locator(`[data-testid="pin-${kind}-${at[0]}-${at[1]}"]`).first().waitFor({ state: 'attached', timeout: ms }).then(() => true, () => false);
  const over = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const login = async (p, phone, staff) => {
    await p.waitForTimeout(2000); await p.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(p.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click();
    await tap(p, 'लॉगिन करें'); await p.waitForTimeout(1000); await p.locator('input:visible').first().fill(phone); await tap(p, /OTP भेजें/); await p.waitForTimeout(2500);
    await p.locator('input:visible').first().fill(otp); await tap(p, /लॉगिन करें|आगे बढ़ें|सत्यापित/); await p.waitForTimeout(4000);
    const later = p.getByText('बाद में', { exact: true }); if (await later.count()) { await later.first().click(); await p.waitForTimeout(1000); }
    const s = p.getByText(staff ? 'स्टाफ़ के रूप में लॉगिन करें' : /ग्राहक के रूप में/, staff ? { exact: true } : undefined); if (await s.count()) { await s.first().click(); await p.waitForTimeout(3000); }
  };
  try {
    await login(b.page, rid, true); await login(a.page, cus);
    // the order, on the customer's phone
    await a.page.getByRole('tab', { name: /ऑर्डर/ }).or(a.page.getByLabel(/^ऑर्डर/)).filter({ visible: true }).last().click(); await a.page.waitForTimeout(1500); await tap(a.page, new RegExp(no)); check(await see(a.page, /राइडर तय नहीं|डिलीवरी पार्टनर|इंतज़ार/), 'order open, no rider yet');
    check(await see(b.page, no), 'rider sees it'); await b.page.getByText('मैं ले रहा हूँ', { exact: true }).filter({ visible: true }).first().click(); check(await see(b.page, no), 'took it');
    if (process.env.FB_GOOGLE) check(await a.page.getByTestId('google-map').first().waitFor({ timeout: 15000 }).then(() => true, () => false), 'Google map in use');
    check(await pin(a.page, 'rider', ['25.7461111', '81.9591111']), 'customer: he stands on her map, exactly'); check(await pin(a.page, 'pin', HOME, 3000), 'and her own home'); await a.page.waitForTimeout(500);
    await a.page.locator('[data-testid^="pin-rider"]').first().scrollIntoViewIfNeeded(); await shot(a.page, dir, 'live-order');
    await b.page.getByText(new RegExp(no)).filter({ visible: true }).last().click(); await b.page.waitForTimeout(1500); await tap(b.page, 'दोनों नक्शे'); check((await pin(b.page, 'pin', HOME)) && (await pin(b.page, 'rider', ['25.7461111', '81.9591111'])), 'rider’s two maps: her exact pin and himself'); await b.page.waitForTimeout(800); await shot(b.page, dir, 'live-rider-maps'); await b.page.goBack(); await b.page.waitForTimeout(800); await b.page.goBack();
    await b.page.waitForTimeout(9000); await b.page.evaluate(() => { globalThis.__FB_GPS__ = { lat: 25.7455555, lng: 81.9585555, accuracy: 9 }; }); check(await pin(a.page, 'rider', ['25.7455555', '81.9585555'], 25000), 'he moves by himself'); check((await over(a.page)) <= 0, 'fits 360');
    // full screen, two fingers
    await a.page.addStyleTag({ content: '[data-testid=map]{touch-action:none}' }); // on a phone the page itself is never pinched
    await tap(a.page, 'बड़ा नक्शा'); await a.page.waitForTimeout(800); const map = a.page.locator('[data-testid=map]').filter({ visible: true }).last(); const box = await map.boundingBox(); check(box.height > 600, `big map ${Math.round(box.width)}×${Math.round(box.height)}`);
    if (!process.env.FB_GOOGLE) { // Google's own map does the fingers itself
    const cdp = await a.page.context().newCDPSession(a.page); await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); const touch = async (type, pts) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) }); await a.page.waitForTimeout(20); };
    const home = async () => (await a.page.locator('[data-testid^="pin-pin"]').filter({ visible: true }).last().boundingBox()); const far = async () => { const h = await home(); const k = await a.page.locator('[data-testid^="pin-rider"]').filter({ visible: true }).last().boundingBox(); return Math.hypot(h.x - k.x, h.y - k.y); };
    const d0 = await far(); await touch('touchStart', [[150, 400], [210, 400]]); for (let i = 1; i <= 10; i++) await touch('touchMove', [[150 - i * 5, 400], [210 + i * 5, 400]]); await touch('touchEnd', []); await a.page.waitForTimeout(400); const d1 = await far(); check(d1 > d0 * 1.6, `two fingers enlarge it (${d0.toFixed(0)} → ${d1.toFixed(0)} px)`);
    const h0 = await home(); await touch('touchStart', [[180, 500]]); for (let i = 1; i <= 8; i++) await touch('touchMove', [[180 + i * 5, 500 - i * 5]]); await touch('touchEnd', []); await a.page.waitForTimeout(300); const h1 = await home(); const [mx, my] = [h1.x - h0.x, h0.y - h1.y]; /* the browser swallows the first ~15 px of a touch */ check(mx >= 20 && mx <= 41 && Math.abs(mx - my) < 2, `one finger moves it (${(h1.x - h0.x).toFixed(0)}, ${(h1.y - h0.y).toFixed(0)})`);
    }
    await shot(a.page, dir, 'live-big'); await tap(a.page, 'छोटा करें');
    const [as, code] = sql(`SELECT id, delivery_otp FROM delivery_assignments WHERE order_id=(SELECT id FROM orders WHERE order_number='${no}') ORDER BY id DESC LIMIT 1`).split('\t');
    clear(); await call('/auth/otp/send', null, { phone: rid }); const rt = (await call('/auth/otp/verify', null, { phone: rid, otp })).accessToken; clear(); for (const [s, x] of [['pickup', {}], ['start', {}], ['complete', { otp: code }]]) await call(`/delivery/assignments/${as}/${s}`, rt, x); check(sql(`SELECT status FROM orders WHERE order_number='${no}'`) === 'DELIVERED', 'delivered');
    // a medicine parcel, packed and waiting at the store
    sql(`INSERT IGNORE INTO sellers (name, slug, address, commission_pct, lat, lng) VALUES ('जनता मेडिकल स्टोर', 'med-live', 'रानीगंज बाज़ार', 0, ${SHOP[0]}, ${SHOP[1]})`); const shop = sql("SELECT id FROM sellers WHERE slug='med-live'");
    sql(`INSERT IGNORE INTO med_stores (seller_id, licence_no, licence_till, pharmacist, pharmacist_reg) VALUES (${shop}, 'UP72/20B/77', CURDATE() + INTERVAL 400 DAY, 'दिनेश तिवारी', '45871')`); const md = `MD-20260101-${String(Date.now()).slice(-4)}`;
    sql(`INSERT INTO med_orders (med_number, kind, customer_id, seller_id, status, by_rider, ship_name, ship_village, ship_line1, ship_lat, ship_lng, items_total, delivery_fee, total, pay_method, amount_paid, paid_at, delivery_otp) VALUES ('${md}', 'LIST', ${cid}, ${shop}, 'READY', 1, 'सावित्री देवी', 'सुवंसा', 'रामलाल का घर', ${HOME[0]}, ${HOME[1]}, 44, 20, 64, 'WALLET', 64, NOW(), '4821')`); const oid = sql(`SELECT id FROM med_orders WHERE med_number='${md}'`);
    sql(`INSERT INTO med_order_items (order_id, name, pack, quantity, price, line_total, batch_no, expiry) VALUES (${oid}, 'ORS पाउडर', '21 ग्राम', 2, 22, 44, 'OR-1', CURDATE() + INTERVAL 400 DAY); INSERT INTO med_trips (order_id, kind, earning) VALUES (${oid}, 'DELIVER', 20)`);
    await b.page.getByRole('tab').or(b.page.getByRole('link')).filter({ visible: true }).first().click(); await b.page.waitForTimeout(1000); await b.page.evaluate(() => { globalThis.__FB_GPS__ = { lat: 25.7462222, lng: 81.9592222, accuracy: 9 }; });
    check(await see(b.page, 'दवा पहुँचानी है', 45000), 'rider: medicine to deliver'); check(await see(b.page, 'दुकान से ग्राहक तक'), 'what kind'); check(!(await b.page.getByText('सावित्री देवी').first().isVisible().catch(() => false)), 'no name before he takes it'); await shot(b.page, dir, 'med-offer'); await tap(b.page, 'मैं ले रहा हूँ'); check(await see(b.page, 'काम आपका हो गया। पहले दुकान पहुँचें।'), 'taken');
    check((await pin(b.page, 'pickup', SHOP)) && (await pin(b.page, 'pin', HOME)), 'both pins exact'); await b.page.waitForTimeout(600); await shot(b.page, dir, 'med-trip'); check((await over(b.page)) <= 0, 'rider fits 360');
    await a.page.goBack(); await a.page.waitForTimeout(1500); await a.page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(a.page.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click(); await tap(a.page, 'मेरी दवा के ऑर्डर'); await a.page.waitForTimeout(1500); await a.page.getByText(/जनता मेडिकल स्टोर/).filter({ visible: true }).first().click();
    check(await see(a.page, /दुकान से दवा लेने जा रहे हैं/), 'customer: who is going'); check(await pin(a.page, 'rider', ['25.7462222', '81.9592222'], 25000), 'and where he is'); await tap(b.page, 'दुकान से पैकेट ले लिया'); check(await see(a.page, /आपकी दवा ला रहे हैं/), 'on the way'); if (process.env.FB_GOOGLE) { const eta = async (p) => p.getByTestId('eta').filter({ visible: true }).first().innerText({ timeout: 12000 }).catch(() => ''); const [x, y] = [await eta(a.page), await eta(b.page)]; check(/मिनट/.test(x) && x === y, `both see the road ahead: "${x}" / "${y}"`); check(await a.page.getByTestId('google-line').first().count() > 0, 'and the line on the map'); } check(await see(a.page, '4821'), 'her code'); await a.page.waitForTimeout(500); await shot(a.page, dir, 'med-follow');
    await b.page.getByLabel(/4 अंक का कोड पूछें/).filter({ visible: true }).last().fill('4821'); await tap(b.page, 'पहुँचा दी'); check(await see(b.page, /कमाई वॉलेट में आ गई/), 'delivered, paid'); check(sql(`SELECT status FROM med_orders WHERE id=${oid}`) === 'DELIVERED', 'DB');
  } catch (e) { fail++; console.log('ERROR', String(e).replace(/\b[6-9]\d{9}\b/g, '<phone>').slice(0, 600)); await shot(a.page, dir, 'live-err-a'); await shot(b.page, dir, 'live-err-b'); }
  const errs = [...a.errors, ...b.errors]; check(errs.length === 0, `no page errors (${errs.length}) ${errs[0] ?? ''}`);
  await a.browser.close(); await b.browser.close(); console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
