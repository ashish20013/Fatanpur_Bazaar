// App flow (v2 P11d, A47): guest makes a wedding list → login keeps it → occasion, day, address → sent; the admin prices it on his phone;
// the customer pays from the wallet; delivered. Sandbox only.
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
  await j('/admin/settings', { token: at, method: 'PUT', body: { changes: { feature_bulk_order_enabled: '1' }, confirm: true } });
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const wallet = sql(`SELECT balance FROM wallets WHERE user_id=${cid}`);
  sql(`UPDATE bulk_requests SET status='CANCELLED' WHERE customer_id=${cid} AND status IN ('NEW','CONTACTED','QUOTED'); UPDATE wallets SET balance=9000 WHERE user_id=${cid}; DELETE FROM otp_requests; DELETE FROM rate_limits`);
  const { browser, page, errors } = await openApp();
  const vis = (p, t, ms = 8000) => p.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (p, t) => p.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).last().click();
  const login = async (p, ph) => {
    await p.getByText(/OTP भेजें/).filter({ visible: true }).first().waitFor({ timeout: 8000 });
    await p.locator('input:not([type=checkbox]):visible').first().fill(ph);
    await tap(p, /OTP भेजें/);
    await p.waitForTimeout(2500);
    await p.locator('input:not([type=checkbox]):visible').first().fill(otp);
    await tap(p, /लॉगिन करें|आगे बढ़ें|सत्यापित/);
    await p.waitForTimeout(4000);
    const later = p.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await p.waitForTimeout(1200); }
  };
  // C185: big orders open from the menu only
  const menu = async (p) => {
    await p.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(p.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click();
    await tap(p, 'पूजा-शादी (बड़े ऑर्डर की बुकिंग)');
  };
  let staff = null;
  try {
    await menu(page);
    check(await vis(page, /घंटे में हम आपसे बात करेंगे/), 'says when we will talk to him');
    await page.getByLabel('आपकी लिस्ट').fill('200 kilo aloo, dal 50 kilo\n500 pattal\n1 dragonfruit');
    await tap(page, 'सामान देखें');
    check(await vis(page, 'जाँच लें'), 'check screen');
    check((await page.getByLabel('आलू — 5 किलो').inputValue()) === '40', '200 kilo = 40 packs of 5 (no per-order limit)');
    await page.getByText(/^अरहर दाल · 50 × 1 किलो$/).click();
    await page.getByLabel('आलू — 5 किलो').fill('30');
    await page.getByText('हटाएं', { exact: true }).last().click();
    check(await vis(page, /^आगे बढ़ें · 3 चीज़ें · अनुमान ₹/), 'unknown plates stay in the list, the removed fruit does not');
    await shot(page, dir, 'bulk-check');
    await tap(page, /^आगे बढ़ें · 3 चीज़ें/);
    await tap(page, 'शादी');
    await page.getByLabel('अगला महीना').click();
    await page.getByLabel(/^15 /).click();
    await page.getByLabel('लगभग कितने लोग (न पता हो तो खाली छोड़ें)').fill('300');
    await shot(page, dir, 'bulk-when');
    await tap(page, 'आगे बढ़ने के लिए लॉगिन करें');
    await login(page, phone);
    await menu(page);
    check(await vis(page, 'लिस्ट भेजें'), 'after login the form is as he left it');
    check((await page.getByLabel('लगभग कितने लोग (न पता हो तो खाली छोड़ें)').inputValue()) === '300', 'people kept');
    await page.waitForTimeout(1500);
    await tap(page, 'लिस्ट भेजें');
    check(await vis(page, 'लिस्ट मिल गई'), 'sent');
    check(await vis(page, 'दाम हम बताएंगे'), 'plates: we will tell the price');
    const row = sql(`SELECT bulk_number, occasion, people, est_total, status FROM bulk_requests WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`).split('\t');
    check(row[1] === 'WEDDING' && row[2] === '300' && row[4] === 'NEW', `saved ${row.slice(1).join(' ')}`);

    staff = await openApp();
    const s = staff.page;
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    await s.getByRole('tab', { name: /प्रोफ़ाइल|प्रोफ़ाइल/ }).or(s.getByRole('link', { name: /प्रोफ़ाइल|प्रोफ़ाइल/ })).first().click();
    await tap(s, 'लॉगिन करें');
    await login(s, adm);
    const asStaff = s.getByText(/स्टाफ़ के रूप में|एडमिन पैनल|पैनल/).filter({ visible: true });
    if (await asStaff.count()) { await asStaff.first().click(); await s.waitForTimeout(2000); }
    await s.getByRole('tab', { name: 'Menu' }).or(s.getByRole('link', { name: 'Menu' })).first().click();
    await tap(s, 'Big orders');
    await tap(s, row[0]);
    await tap(s, 'I have talked to him');
    check(await vis(s, 'Marked: you have talked to him'), 'admin: talked');
    check(await vis(s, 'Every item needs a name, a count and a price.'), 'admin: plates need a price first');
    await s.getByLabel('Item 3 count').fill('500');
    await s.getByLabel('Item 3 price').fill('1.50');
    await s.getByLabel('Item 1 price').fill('100');
    await s.getByLabel('Item 2 price').fill('60');
    await s.getByLabel('Item 2 count').fill('50');
    await s.getByLabel('Delivery charge').fill('100');
    check(await vis(s, 'Total ₹6850.00'), 'admin: total 3000 + 3000 + 750 + 100');
    await shot(s, dir, 'bulk-admin');
    await tap(s, 'Send the price');
    check(await vis(s, 'Price sent to the customer'), 'admin: price sent');

    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.goBack().catch(() => undefined);
    await page.waitForTimeout(1500);
    if (!(await vis(page, 'मेरे बड़े ऑर्डर', 1500))) await page.getByRole('tab', { name: /प्रोफ़ाइल|प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल|प्रोफ़ाइल/ })).first().click();
    await tap(page, 'मेरे बड़े ऑर्डर');
    await page.getByText(new RegExp(row[0])).filter({ visible: true }).first().click();
    check(await vis(page, 'पक्का दाम आ गया'), 'customer sees the final price');
    await shot(page, dir, 'bulk-quote');
    check(await vis(page, 'अभी एडवांस') && await vis(page, '₹2055.00') && await vis(page, '₹4795.00'), 'advance 30% now, the rest at delivery');
    await tap(page, 'वॉलेट से ₹2055.00 दें');
    check(await vis(page, 'एडवांस मिल गया'), 'advance paid from the wallet');
    check(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`) === '6945.00', 'wallet 9000 → 6945');
    await tap(s, 'All big orders');
    await tap(s, /^Accepted/);
    await tap(s, row[0]);
    check(await vis(s, /Take ₹4795\.00 at delivery/), 'admin: told what to take');
    await tap(s, 'Delivered');
    await s.waitForTimeout(800);
    check(sql(`SELECT status FROM bulk_requests WHERE bulk_number='${row[0]}'`) === 'PAID', 'admin: not delivered while money is due');
    await shot(page, dir, 'bulk-balance');
    await tap(page, 'वॉलेट से ₹4795.00 दें');
    check(await vis(page, 'भुगतान हो गया'), 'the rest is paid');
    check(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`) === '2150.00', 'wallet 6945 → 2150');
    await tap(s, 'All big orders');
    await tap(s, /^Accepted/);
    await tap(s, row[0]);
    await tap(s, 'Delivered');
    check(await vis(s, 'Marked delivered'), 'admin: delivered');
    // C174: money goes back the way it came
    await s.getByLabel('Reason', { exact: true }).fill('पत्तल कम आए');
    await s.getByLabel('Amount', { exact: true }).last().fill('100');
    await tap(s, 'Give back');
    check(await vis(s, 'Money back') && (await vis(s, 'To his wallet')), 'admin: ₹100 back to where it came from');
    check(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`) === '2250.00', 'wallet 2150 → 2250');
    const odd = [...errors, ...staff.errors];
    check(odd.length === 0, `no page errors ${odd.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-300).replace(/\b[6-9]\d{9}\b/g, '<phone>'));
    await page.screenshot({ path: `${dir}/bulk-error.png` });
    if (staff) await staff.page.screenshot({ path: `${dir}/bulk-error2.png` });
    fail++;
  } finally {
    sql(`UPDATE wallets SET balance=${wallet} WHERE user_id=${cid}`);
    await browser.close();
    if (staff) await staff.browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
