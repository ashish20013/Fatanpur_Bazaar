// App flow (v2 P9c-2): the worker panel — choose work → "काम पर हूँ" → new job → "यह काम लूँ" → start → customer's
// code → done (DB: COMPLETED, wallet credited). Sandbox only; the test customer books a job, then is a worker for the
// run and goes back to CUSTOMER afterwards.
const { execSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const API = (process.env.FB_API_LOCAL ?? 'http://127.0.0.1:3100') + '/v1';
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const j = async (path, { token, body } = {}) => {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-idempotency-key': randomUUID(), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  const cat = sql("SELECT id FROM categories WHERE item_type='SERVICE' AND slug='ghar-marammat'");
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    sql(`UPDATE categories SET worker_booking=1 WHERE id=${cat}`);
    sql(`UPDATE wallets SET balance=5000 WHERE user_id=${uid}`);
    sql(`DELETE FROM worker_skills WHERE user_id=${uid}; DELETE FROM worker_profiles WHERE user_id=${uid}`);
    await j('/auth/otp/send', { body: { phone } });
    const ct = (await j('/auth/otp/verify', { body: { phone, otp } })).body.data.accessToken;
    const addr = (await j('/users/me/addresses', { token: ct })).body.data[0];
    const svc = sql(`SELECT id FROM products WHERE category_id=${cat} AND is_available=1 LIMIT 1`);
    // a free slot, asked for like the customer's screen does (a slot takes only so many bookings)
    const slug = sql(`SELECT slug FROM products WHERE id=${svc}`);
    let slot;
    for (let d = 10; d <= 27 && !slot; d++) {
      const date = `2027-02-${d}`;
      const free = ((await j(`/catalog/services/${slug}/slots?date=${date}`)).body.data ?? []).find((x) => x.available);
      if (free) slot = { date, start: free.start };
    }
    const b = await j('/orders', { token: ct, body: { addressId: addr.id, items: [{ productId: Number(svc), quantity: 1 }], paymentMethod: 'UPI', useWallet: true, orderType: 'SERVICE', slot } });
    check(b.status === 201, `booking paid from wallet ${b.status} ${b.body.error?.message ?? ''}`);
    const no = b.body.data.orderNumber;
    sql(`UPDATE users SET role='WORKER' WHERE id=${uid}; DELETE FROM otp_requests; DELETE FROM rate_limits`);
    await page.waitForTimeout(31000); // role cache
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
    await page.getByText('नए काम लें, काम पूरा करें, कमाई देखें', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    let body = await texts();
    check(body.includes('कारीगर पैनल') && body.includes('पहले अपना काम चुनें'), 'panel asks for skills');
    await page.getByRole('checkbox', { name: /मरम्मत/ }).first().click();
    await page.getByText('सेव करें', { exact: true }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('switch', { name: 'काम पर हूँ' }).click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT is_available FROM worker_profiles WHERE user_id=${uid}`) === '1', 'available in DB');
    check(sql(`SELECT COUNT(*) FROM worker_skills WHERE user_id=${uid} AND category_id=${cat}`) === '1', 'skill in DB');
    body = await texts();
    check(body.includes('यह काम लूँ'), 'offer shown');
    await shot(page, dir, 'worker-1-offer');
    await page.getByText('यह काम लूँ', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes('काम आपका हुआ') && body.includes(no), 'job taken');
    check(sql(`SELECT status FROM orders WHERE order_number='${no}'`) === 'ASSIGNED', 'ASSIGNED in DB');
    await page.getByText('काम शुरू', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    const code = sql(`SELECT sb.completion_otp FROM service_bookings sb JOIN orders o ON o.id=sb.order_id WHERE o.order_number='${no}'`);
    await page.getByLabel('ग्राहक का कोड (4 अंक)').first().fill(code);
    await page.getByText('काम पूरा', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    check(sql(`SELECT status FROM orders WHERE order_number='${no}'`) === 'COMPLETED', 'COMPLETED in DB');
    check(Number(sql(`SELECT COUNT(*) FROM wallet_transactions t JOIN wallets w ON w.id=t.wallet_id WHERE w.user_id=${uid} AND t.reference_id='${no}' AND t.source='RIDER_EARNING'`)) === 1, 'wallet credited');
    await shot(page, dir, 'worker-2-done');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 0, 'no h-scroll');
    check(errors.length === 0, 'console 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id=${uid}; UPDATE categories SET worker_booking=0 WHERE id=${cat}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
