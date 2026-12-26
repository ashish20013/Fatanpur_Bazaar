// App flow (customer, v2 P11b, A45): Home → "पूरी लिस्ट बोलकर…" → speak (stand-in for the phone's recognizer) → check → choose the doubtful
// one → a guest is sent to login and the list is still there → cart. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_ADMIN_PHONE: adm, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body, method } = {}) => (await fetch(API + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  await j('/auth/otp/send', { body: { phone: adm } });
  const at = (await j('/auth/otp/verify', { body: { phone: adm, otp } })).data.accessToken;
  await j('/admin/settings', { token: at, method: 'PUT', body: { changes: { feature_list_shopping_enabled: '1' }, confirm: true } });
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  sql(`DELETE ci FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=${cid}; DELETE FROM otp_requests; DELETE FROM rate_limits`);
  const { browser, page, errors } = await openApp();
  const vis = (t, ms = 8000) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  try {
    await page.getByText('लिस्ट ऑर्डर', { exact: true }).filter({ visible: true }).last().click({ timeout: 15000 });
    await page.getByText(/^🎤 बोलें$/).click();
    check(await vis('इस फ़ोन में बोलकर लिखना नहीं चलता — कृपया लिखें।'), 'phone without speech: told to write');
    await page.evaluate(() => { globalThis.__FB_SPEECH__ = { code: 'NOTHING' }; });
    await page.getByText(/^🎤 बोलें$/).click();
    check(await vis('कुछ सुनाई नहीं दिया — फिर से बोलें।'), 'nothing heard: told so');
    await page.evaluate(() => { globalThis.__FB_SPEECH__ = 'दो किलो आलू आधा किलो प्याज दाल एक किलो'; });
    await page.getByText(/^🎤 बोलें$/).click();
    await page.getByText(/^🎤 और बोलें$/).waitFor({ timeout: 5000 });
    await page.evaluate(() => { globalThis.__FB_SPEECH__ = 'ड्रैगनफ्रूट'; });
    await page.getByText(/^🎤 और बोलें$/).click();
    await page.waitForTimeout(900);
    check((await page.getByLabel('आपकी लिस्ट').inputValue()) === 'दो किलो आलू आधा किलो प्याज दाल एक किलो\nड्रैगनफ्रूट', 'both sentences are in the box');
    await page.getByText('सामान देखें', { exact: true }).click();
    check(await vis('जाँच लें'), 'check screen');
    check(await vis(/2 × 1 किलो · ₹/), 'आलू: 2 × 1 किलो');
    check(await vis('इतने का पैकेट नहीं है — पास वाला दिखाया है'), 'half kilo: says there is no such pack');
    check(await vis('इनमें से कौन सा?'), 'दाल: asks which one');
    check(await vis('यह हमें नहीं मिला'), 'unknown item is said, not dropped');
    check(await vis(/^1 चीज़ें अभी चुनी नहीं गई/), 'one still to choose');
    check(await vis(/^कार्ट में डालें · 2 सामान/), 'button counts only the chosen');
    await page.getByText(/^अरहर दाल · 1 × 1 किलो$/).click();
    check(await vis(/^कार्ट में डालें · 3 सामान/), 'chosen → three');
    await page.getByLabel('बढ़ाएं आलू').click();
    check(await vis(/3 × 1 किलो · ₹/), '+ works');
    await shot(page, dir, 'list-check');
    await page.getByText(/^कार्ट में डालें · 3 सामान/).click();
    // guest → login → the list is still there
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().waitFor({ timeout: 8000 });
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).filter({ visible: true }).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    if (!(await vis(/^कार्ट में डालें · 3 सामान/, 2000))) await page.getByText('लिस्ट ऑर्डर', { exact: true }).filter({ visible: true }).last().filter({ visible: true }).click();
    check(await vis(/^कार्ट में डालें · 3 सामान/), 'after login the checked list is still there');
    await page.getByText(/^कार्ट में डालें · 3 सामान/).filter({ visible: true }).click();
    await page.waitForTimeout(3000);
    const cart = sql(`SELECT GROUP_CONCAT(CONCAT(p.slug,'=',ci.quantity) ORDER BY p.id) FROM cart_items ci JOIN carts c ON c.id=ci.cart_id JOIN products p ON p.id=ci.product_id WHERE c.user_id=${cid}`);
    check(cart === 'aloo-potato=3,pyaz-onion=1,arhar-dal-toor=1', `cart in the database: ${cart}`);
    check(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-300));
    await page.screenshot({ path: `${dir}/list-error.png` });
    fail++;
  } finally {
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
