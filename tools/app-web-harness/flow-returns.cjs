// App flows (v2 P8a, A42). FB_ROLE=rider: at the door, hand one item back before the OTP → bill down.
// FB_ROLE=customer: right after delivery, "शिकायत करें" with a photo (mocked picker → real JPEG) → registered.
// Setup through the API (customer order → admin ready + assign → rider accept/pickup). Sandbox only.
const { execSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const role = process.env.FB_ROLE;
const cus = process.env.FB_CUSTOMER_PHONE, adm = process.env.FB_ADMIN_PHONE, otp = process.env.FB_TEST_OTP;
const rid = process.env.FB_RIDER_PHONE;
const api = process.env.FB_API_LOCAL + '/v1';
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const j = async (p, tok, body, method, extra = {}) => (await fetch(api + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined })).json();
const login = async (phone) => {
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
  await j('/auth/otp/send', null, { phone });
  return (await j('/auth/otp/verify', null, { phone, otp })).data.accessToken;
};
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const ctok = await login(cus);
  const addr = (await j('/users/me/addresses', ctok)).data[0].id;
  const prods = (await j('/catalog/products?perPage=24', ctok)).data.filter((p) => p.inStock !== false).slice(0, 2);
  const no = (await j('/orders', ctok, { addressId: addr, items: prods.map((p) => ({ productId: p.id, quantity: 2 })), paymentMethod: 'COD' }, null, { 'x-idempotency-key': randomUUID() })).data.orderNumber;
  const oid = sql(`SELECT id FROM orders WHERE order_number='${no}'`);
  const atok = await login(adm);
  for (const status of ['PREPARING', 'READY_FOR_PICKUP']) await j(`/admin/orders/${no}/status`, atok, { status }, 'PATCH');
  const riderId = sql(`SELECT id FROM users WHERE phone LIKE '%${rid.slice(-10)}' LIMIT 1`);
  sql(`UPDATE staff_profiles SET is_available=1 WHERE user_id=${riderId}`);
  await j(`/admin/orders/${no}/assign`, atok, { riderId: Number(riderId) });
  const a = sql(`SELECT CONCAT(id,'|',delivery_otp) FROM delivery_assignments WHERE order_id=${oid} ORDER BY id DESC LIMIT 1`).split('|');
  const rtok = await login(rid);
  await j(`/delivery/assignments/${a[0]}/accept`, rtok, {});
  await j(`/delivery/assignments/${a[0]}/pickup`, rtok, {});
  if (role === 'customer') await j(`/delivery/assignments/${a[0]}/complete`, rtok, { otp: a[1] });
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
  console.log('order', no, sql(`SELECT status FROM orders WHERE id=${oid}`));
  const phone = role === 'customer' ? cus : rid;
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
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
    if (role === 'rider') {
      const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
      if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
      await page.getByText('ऑर्डर', { exact: true }).last().click();
      await page.waitForTimeout(2500);
      console.log('rider list:', (await texts()).slice(0, 500));
      await page.getByText(no).first().click();
      await page.waitForTimeout(2500);
      console.log('rider order:', (await texts()).slice(0, 900));
      await page.getByText('ग्राहक ने कुछ सामान वापस किया?', { exact: true }).first().click();
      await page.waitForTimeout(600);
      await page.getByRole('checkbox').first().click();
      await page.getByText('टूटा / खराब', { exact: true }).first().click();
      await page.getByText('वापस लें', { exact: true }).last().click();
      await page.waitForTimeout(2500);
      const body = await texts();
      await shot(page, dir, 'door-return');
      check(/सामान वापस लिया — अब ₹/.test(body), 'rider sees the new amount');
      const o = sql(`SELECT CONCAT(grand_total,'|',final_grand_total) FROM orders WHERE id=${oid}`).split('|');
      check(Number(o[1]) < Number(o[0]), `DB total down ${o[0]} → ${o[1]}`);
      check(sql(`SELECT COUNT(*) FROM audit_logs WHERE action='order.return_at_door' AND entity_id='${no}'`) === '1', 'audited');
    } else {
      await page.getByRole('tab', { name: /ऑर्डर/ }).or(page.getByRole('link', { name: /ऑर्डर/ })).first().click();
      await page.waitForTimeout(2500);
      await page.getByText(no).first().click();
      await page.waitForTimeout(3000);
      let body = await texts();
      check(/शिकायत करें — /.test(body), 'complaint box open after delivery');
      await page.getByRole('checkbox').first().click();
      await page.getByText('टूटा / खराब', { exact: true }).first().click();
      await page.getByText('शिकायत भेजें', { exact: true }).last().click();
      await page.waitForTimeout(800);
      check((await texts()).includes('सामान की फ़ोटो ज़रूरी है'), 'photo required');
      await page.getByText('सामान की फ़ोटो चुनें *', { exact: true }).first().click();
      await page.waitForTimeout(1500);
      await page.getByText('शिकायत भेजें', { exact: true }).last().click();
      await page.waitForTimeout(3000);
      body = await texts();
      await shot(page, dir, 'complaint');
      check(/आपकी शिकायत: टूटा \/ खराब · जाँच हो रही है/.test(body), 'complaint registered');
      check(sql(`SELECT CONCAT(status,'|',LEFT(photo_path,19)) FROM order_complaints WHERE order_id=${oid}`) === 'OPEN|private/complaints/', 'DB: open, private photo');
    }
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(w <= 0, 'no horizontal scroll');
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
