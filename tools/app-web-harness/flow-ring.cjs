// App flow (rider, v2 P15 / C258): the phone rings with the app closed, behind another app and on the lock screen. The native
// side (PhoneAlerts.kt) is played by mocks/react-native.ts: the flow says what the phone allows and what was tapped, and
// reads what the app asked the phone to do. The real sound needs a real phone. Sandbox only.
const { execSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { openApp, shot: snap } = require('./lib.cjs');
/** after the sheet has slid in */
const shot = async (page, ...a) => { await page.waitForTimeout(700); await snap(page, ...a); };
const dir = process.argv[2];
const { FB_CUSTOMER_PHONE: cus, FB_ADMIN_PHONE: adm, FB_RIDER_PHONE: rid, FB_TEST_OTP: otp } = process.env;
const api = process.env.FB_API_LOCAL + '/v1';
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
// C293 — at night nothing rings; the flow must not depend on the hour it runs at
sql("UPDATE settings SET value='0' WHERE `key`='quiet_hours_enabled'");
const j = async (p, tok, body, method, extra = {}) => (await fetch(api + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined })).json();
const login = async (phone) => {
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
  await j('/auth/otp/send', null, { phone });
  return (await j('/auth/otp/verify', null, { phone, otp })).data.accessToken;
};
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const riderId = sql(`SELECT id FROM users WHERE phone LIKE '%${rid.slice(-10)}' LIMIT 1`);
  sql(`UPDATE staff_profiles SET is_available=1 WHERE user_id=${riderId}; UPDATE delivery_assignments SET status='CANCELLED' WHERE rider_id=${riderId} AND status IN ('OFFERED','ACCEPTED','PICKED_UP');`);
  const [ctok, atok] = [await login(cus), await login(adm)];
  const addr = (await j('/users/me/addresses', ctok)).data[0].id;
  const prods = (await j('/catalog/products?perPage=24', ctok)).data.filter((p) => p.inStock !== false).slice(0, 2);
  sql(`UPDATE products SET stock_qty=50 WHERE stock_qty<5 AND id IN (${prods.map((p) => p.id).join(',')})`);
  const order = async () => { const r = await j('/orders', ctok, { addressId: addr, items: prods.map((p) => ({ productId: p.id, quantity: 2 })), paymentMethod: 'COD' }, null, { 'x-idempotency-key': randomUUID() }); if (!r.data) throw new Error('order refused: ' + JSON.stringify(r.error)); return r.data.orderNumber; };
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits');

  const { browser, page, errors } = await openApp({ media: true });
  const sees = (re) => page.getByText(re).filter({ visible: true }).first().waitFor({ timeout: 9000 }).then(() => true, () => false);
  const press = (name) => page.getByText(name, { exact: true }).filter({ visible: true }).last().click();
  const asked = (name) => page.evaluate((n) => globalThis.__FB_PHONE__.calls.filter((c) => c[0] === n), name);
  const forget = () => page.evaluate(() => { globalThis.__FB_PHONE__.calls.length = 0; });
  /** the app goes behind another one / comes back, maybe because he tapped a notification */
  const app = (front, launch = null) => page.evaluate(([f, l]) => {
    if (l) globalThis.__FB_PHONE__.launch = l;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (f ? 'visible' : 'hidden') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, [front, launch]);
  try {
    await page.waitForTimeout(2500);
    // this phone allows nothing: a partner must be told without looking for it
    await page.evaluate(() => Object.assign(globalThis.__FB_PHONE__.status, { allowed: false, fullScreen: false, battery: false, maker: 'Xiaomi' }));
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await press('लॉगिन करें');
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(rid);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    check(!(await sees(/इस फ़ोन पर घंटी नहीं बजेगी/)), 'nothing jumps up before he has chosen his panel');
    const staff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await staff.count()) { await staff.first().click(); await page.waitForTimeout(3000); }
    check(await sees(/इस फ़ोन पर घंटी नहीं बजेगी/), 'a partner’s phone that cannot ring says so by itself');
    check(await sees(/Autostart/), 'and names the extra switch of this maker');
    await shot(page, dir, 'ring-setup-bad');
    await page.getByText('ठीक करें', { exact: true }).nth(1).click();
    check((await asked('openSettings')).some((c) => c[1] === 'fullScreen'), 'the button opens the right settings page');
    await page.evaluate(() => Object.assign(globalThis.__FB_PHONE__.status, { allowed: true, fullScreen: true, battery: true }));
    await app(false); await app(true);
    check(await sees(/इस फ़ोन पर सब ठीक है/), 'back from the settings: everything fine');
    await page.getByText('कॉल की घंटी', { exact: true }).nth(1).click();
    check((await asked('testHere')).some((c) => c[1] === 'CALL'), 'test without a server');
    await page.getByText('ऑर्डर की घंटी', { exact: true }).last().click();
    check(await sees(/Firebase की चाबी नहीं है|यह फ़ोन सर्वर पर दर्ज नहीं है/), 'the real test says what is missing');
    await shot(page, dir, 'ring-setup-good');
    await page.getByLabel(/बंद करें|Close/).last().click();

    // 1. an order while he looks at the app
    await forget();
    const a = await order();
    check(await sees('नया ऑर्डर आया!'), `app open: the card rings (${a})`);
    check((await asked('startRinging')).length > 0 && (await asked('showIncoming')).length === 0, 'the app itself rings, not Android');
    await shot(page, dir, 'ring-order');
    await press('मना करें');
    await page.waitForTimeout(800);

    // 2. an order while the app is behind another one
    await app(false);
    await forget();
    const b = await order();
    await page.waitForTimeout(2500);
    const shown = await asked('showIncoming');
    check(shown.length === 1 && shown[0][1].tag === b && shown[0][1].takeable === true, 'app behind: Android is asked to ring');
    check((await asked('startRinging')).length === 0, 'and nothing rings twice');
    // he presses "मैं ले रहा हूँ" on the lock screen
    await app(true, { action: 'ACCEPT', callId: null, tag: b, title: 'नया', body: '', data: shown[0][1].data });
    await page.waitForTimeout(2500);
    check(sql(`SELECT COUNT(*) FROM delivery_assignments d JOIN orders o ON o.id=d.order_id WHERE o.order_number='${b}' AND d.rider_id=${riderId} AND d.status='ACCEPTED'`) === '1', 'lock screen button takes the order');
    // and once more on an order that is gone
    await app(false);
    await app(true, { action: 'ACCEPT', callId: null, tag: b, title: 'नया', body: '', data: '{}' });
    check(await sees(new RegExp(`ऑर्डर ${b} नहीं मिला`)), 'too late: he reads why');
    await press('ठीक है');

    // 3. Android opened the app over the lock screen by itself; a ride, answered on its own page
    await app(false);
    await forget();
    await app(true, { action: 'SHOW', callId: null, tag: 'RD-1', title: '🏍 नई सवारी', body: 'रानीगंज → सुवंसा', data: JSON.stringify({ kind: 'ride_offer', rideNumber: 'RD-1', link: '/delivery/rides' }) });
    check(await sees('🏍 नई सवारी') && (await asked('startRinging')).length === 1, 'over the lock screen: card, still ringing');
    await shot(page, dir, 'ring-work');
    const told = page.waitForRequest((r) => r.url().endsWith('/rider/rides/RD-1/decline'), { timeout: 5000 }).then(() => true, () => false);
    await press('व्यस्त हूँ');
    check(await told, 'busy: the server hears it and asks the next rider');
    check((await asked('stopRinging')).length > 0, 'and his phone is silent');
    // the same news by push while the app is open (words only in data)
    await page.evaluate(() => globalThis.__fbPush('fg', { data: { kind: 'worker_offer', orderNumber: 'X-9', title: 'नया काम आया', body: 'बिजली का काम', link: '/worker' } }));
    check(await sees('नया काम आया'), 'push with the app open: same card');
    await press('अभी नहीं');

    // 4. calls
    sql(`UPDATE settings SET \`value\`='1' WHERE \`key\` IN ('feature_voice_call_enabled','feature_support_chat_enabled')`);
    const ring = async () => (await j(`/admin/support/users/${riderId}/call`, atok, {})).data?.callId;
    await app(false);
    await forget();
    const c1 = await ring();
    await page.waitForTimeout(2500);
    check((await asked('showCall')).some((c) => c[1] === c1), 'a call behind another app: Android rings');
    await app(true, { action: 'ANSWER', callId: c1, tag: null, title: null, body: null, data: null });
    await page.waitForTimeout(3500);
    check(sql(`SELECT status FROM calls WHERE call_uuid='${c1}'`) === 'ACTIVE', '"answer" on the lock screen picks up, no second button');
    check((await asked('endCall')).length > 0, 'and Android stops ringing');
    await j(`/calls/${c1}/end`, atok, { reason: 'HANGUP' });
    await page.waitForTimeout(6500);
    const c2 = await ring();
    check(await sees('उठाएँ') && await sees('मना करें'), 'app open: the whole screen is the call');
    await shot(page, dir, 'ring-call');
    await press('मना करें');
    await page.waitForTimeout(1500);
    check(sql(`SELECT status FROM calls WHERE call_uuid='${c2}'`) === 'REJECTED', 'declined');
    check(!/\b[6-9]\d{9}\b/.test(await page.locator('body').innerText()), 'no phone number on the screen');
    const bad = errors.filter((e) => !/409|404|Failed to load resource/.test(e));
    check(bad.length === 0, `no page errors ${bad.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 400), (await page.locator('body').innerText()).slice(-400));
    await shot(page, dir, 'ring-error').catch(() => {});
    fail++;
  }
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
