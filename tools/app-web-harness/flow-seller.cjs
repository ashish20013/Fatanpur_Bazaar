// App flow (seller, v2 P7a): a customer orders → the shop's part is held for packing (task NEW) →
// the shop logs in on the app → "दुकान पैनल" → sees the order (items only, no number) → start → ready.
// Sandbox only: the test customer phone is turned into a SELLER for the run and turned back after.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_CUSTOMER_PHONE;
const otp = process.env.FB_TEST_OTP;
const api = process.env.FB_API_LOCAL + '/v1';
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const j = async (path, tok, body, extra = {}) => {
  const r = await fetch(api + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  let sellerId = '';
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    sql(`UPDATE users SET role='SELLER' WHERE id=${uid}`); // before any login: the API caches role for 30 s
    await j('/auth/otp/send', null, { phone });
    const v = await j('/auth/otp/verify', null, { phone, otp });
    const tok = v.data?.accessToken || v.data?.tokens?.accessToken;
    const addr = (await j('/users/me/addresses', tok)).data[0].id;
    const prod = (await j('/catalog/products?perPage=24', tok)).data.find((p) => p.inStock !== false && (p.stockQty ?? 1) > 0);
    const o = await j('/orders', tok, { addressId: addr, items: [{ productId: prod.id, quantity: 1 }], paymentMethod: 'COD' }, { 'x-idempotency-key': require('node:crypto').randomUUID() });
    const no = o.data?.orderNumber;
    if (!no) console.log('order:', JSON.stringify(o).slice(0, 300), 'addr', addr, 'prod', prod && prod.id);
    check(Boolean(no), 'customer order placed ' + no);
    const oid = sql(`SELECT id FROM orders WHERE order_number='${no}'`);
    sql(`INSERT INTO sellers (user_id,name,slug,is_default,commission_pct,cod_enabled,rating_avg) VALUES (${uid},'हार्नेस किराना','harness-shop-${Date.now()}',0,10,1,0)`);
    sellerId = sql('SELECT MAX(id) FROM sellers');
    sql(`UPDATE order_items SET seller_id=${sellerId} WHERE order_id=${oid}`);
    sql(`INSERT INTO order_seller_tasks (order_id,seller_id,status,item_count,gross) SELECT ${oid},${sellerId},'NEW',COUNT(*),SUM(line_total) FROM order_items WHERE order_id=${oid}`);
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits'); // the app logs in fresh (resend cool-down)

    await page.waitForTimeout(2500);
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
    let body = await texts();
    check(/दुकान पैनल/.test(body), 'choice screen offers the shop panel');
    await page.getByText('दुकान पैनल — नए ऑर्डर, पैकिंग', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    await shot(page, dir, 'seller-1-orders');
    check(body.includes('मेरी दुकान — ऑर्डर'), 'shop panel opens (Hindi)');
    check(body.includes(no), 'the order shows');
    check(/(मिनट में|तक) पैकिंग शुरू करें/.test(body), 'time left to start');
    check(!/\b[6-9]\d{9}\b/.test(body), 'no phone number on screen');
    await page.getByText('पैक करना शुरू करें', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/पैक हो रहा है/.test(body), 'status: packing');
    await page.getByText('पिकअप के लिए तैयार', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM order_seller_tasks WHERE order_id=${oid}`) === 'READY', 'task READY in DB');
    body = await texts();
    check(!body.includes(no), 'gone from the open list');
    await page.getByText('पूरे / रद्द', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    body = await texts();
    await shot(page, dir, 'seller-2-done');
    check(body.includes(no) && /तैयार — राइडर आएगा/.test(body), 'done list shows it ready');
    // P7b — the shop's account: a delivered sale (written straight to the ledger here) shows with commission
    sql(`INSERT INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net) VALUES (${sellerId}, ${oid}, 'SALE', 100.00, 10.00, 10.00, 90.00)`);
    await page.getByText('हिसाब', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    await shot(page, dir, 'seller-3-money');
    check(body.includes('आपका बाकी ₹90.00'), 'account: owed ₹90.00');
    check(body.includes('₹100.00 − कमीशन ₹10.00 = ₹90.00'), 'account: sale line with commission');
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(w <= 0, 'no horizontal scroll');
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id=${uid}`);
    if (sellerId) sql(`UPDATE sellers SET user_id=NULL, status='ARCHIVED' WHERE id=${sellerId}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
