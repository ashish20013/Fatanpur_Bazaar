// App flow (v2 P11f, C171): the shop changes a price while the checkout is open → the order button makes no order and says so;
// a second press orders at the new price. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const item = sql("SELECT id FROM products WHERE slug='aloo-potato'");
  const price = sql(`SELECT price FROM products WHERE id=${item}`);
  const wallet = sql(`SELECT balance FROM wallets WHERE user_id=${cid}`);
  sql(`UPDATE wallets SET balance=0 WHERE user_id=${cid}; DELETE ci FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=${cid}; INSERT INTO cart_items (cart_id, product_id, quantity) SELECT id, ${item}, 3 FROM carts WHERE user_id=${cid} LIMIT 1`);
  const orders = () => Number(sql(`SELECT COUNT(*) FROM orders WHERE customer_id=${cid}`));
  const { browser, page, errors } = await openApp();
  const tab = (re) => page.getByRole('tab', { name: re }).or(page.getByRole('link', { name: re })).first().click();
  try {
    await tab(/प्रोफ़ाइल|Profile/);
    await page.getByText('लॉगिन करें', { exact: true }).filter({ visible: true }).last().click();
    await page.locator('input:not([type=checkbox]):visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:not([type=checkbox]):visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).filter({ visible: true }).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    await tab(/कार्ट|Cart/);
    await page.waitForTimeout(2500);
    await page.getByText(/आगे बढ़ें|ऑर्डर करें|चेकआउट/).filter({ visible: true }).last().click();
    await page.waitForTimeout(3500);
    const sw = page.getByLabel('इसी जगह डिलीवरी करें').filter({ visible: true }).last();
    if (await sw.count()) await sw.click();
    await page.waitForTimeout(1000);
    const n = orders();
    const go = page.getByRole('button', { name: /^ऑर्डर (पक्का )?करें/ }).filter({ visible: true }).last();
    sql(`UPDATE products SET price=price+7 WHERE id=${item}`);
    await go.click();
    check(await page.getByText(/कुल रकम बदल गई है/).filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'price changed → told');
    check(orders() === n, 'and no order');
    await shot(page, dir, 'amount');
    await page.waitForTimeout(1500);
    await go.click();
    await page.waitForTimeout(4000);
    check(orders() === n + 1, 'second press → one order');
    const total = sql(`SELECT grand_total FROM orders WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
    check(Number(total) >= (Number(price) + 7) * 3, `at the new price: ${total}`);
    check(errors.filter((e) => !/422|401/.test(e)).length === 0 /* 401: a browser picture cannot carry the app's token (UPI QR) */, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-300).replace(/\b[6-9]\d{9}\b/g, '<phone>'));
    fail++;
  } finally {
    sql(`UPDATE products SET price=${price} WHERE id=${item}; UPDATE wallets SET balance=${wallet} WHERE user_id=${cid}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
