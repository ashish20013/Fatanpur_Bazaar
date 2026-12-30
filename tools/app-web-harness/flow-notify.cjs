// App flow (customer, C165): a tap on a notification opens what it is about — from the list, from the banner while the app
// is open, and from a push tapped with the app in the background. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const order = sql(`SELECT order_number FROM orders WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
  const ride = sql(`SELECT ride_number FROM rides WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
  sql(`INSERT INTO notifications (user_id, type, title, body, link_url) VALUES (${cid}, 'harness', 'हार्नेस ऑर्डर सूचना', 'टैप करें', '/mera/order/${order}'), (${cid}, 'harness', 'हार्नेस सवारी सूचना', 'टैप करें', '/mera/rides/${ride}')`);
  const { browser, page, errors } = await openApp();
  try {
    await page.waitForTimeout(2500);
    const tab = (n) => page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n })).first();
    await tab(/प्रोफ़ाइल/).click();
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
    // the banner while the app is open (the server's own field name: data.link)
    const fire = (k, link) => page.evaluate(([kind, l]) => globalThis.__fbPush(kind, { notification: { title: 'हार्नेस पुश', body: 'देखें' }, data: { link: l } }), [k, link]);
    await fire('fg', `/mera/order/${order}`);
    await page.getByText('हार्नेस पुश', { exact: true }).click();
    await page.waitForTimeout(2500);
    check(await page.getByText(new RegExp(order)).first().isVisible().catch(() => false), `banner tap → order ${order}`);
    await fire('open', `/mera/rides/${ride}`);
    await page.waitForTimeout(2500);
    check(await page.getByText(new RegExp(ride)).last().isVisible().catch(() => false), `background push tap → ride ${ride}`);
    const before = await page.evaluate(() => document.body.innerText.length);
    await fire('open', '/admin/payments');
    await page.waitForTimeout(1500);
    check((await page.evaluate(() => document.body.innerText.length)) === before, 'a staff link does nothing in a customer’s app');
    await shot(page, dir, 'notify-links');
    // the notification list
    for (let i = 0; i < 4 && !(await tab(/प्रोफ़ाइल/).isVisible().catch(() => false)); i++) {
      await page.locator('[aria-label="Back"]:visible, [aria-label="पीछे"]:visible, [aria-label$=", back"]:visible').first().click({ timeout: 5000 }).catch(() => page.goBack());
      await page.waitForTimeout(1200);
    }
    await tab(/प्रोफ़ाइल/).click();
    await page.waitForTimeout(1500);
    await page.getByText(/^सूचनाएं$|^सूचनाएँ$|^नोटिफिकेशन$/).first().click();
    await page.waitForTimeout(2500);
    await page.getByText('हार्नेस ऑर्डर सूचना', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    check(await page.getByText(new RegExp(order)).last().isVisible().catch(() => false), 'list tap → order');
    // his own switches: order news has none (always on), offers and reminders do
    for (let i = 0; i < 4 && !(await tab(/प्रोफ़ाइल/).isVisible().catch(() => false)); i++) { await page.goBack(); await page.waitForTimeout(1200); }
    await tab(/प्रोफ़ाइल/).click(); await page.waitForTimeout(1500);
    await page.getByText('सूचनाएँ: क्या आए, क्या नहीं', { exact: true }).click(); await page.waitForTimeout(2500);
    await shot(page, dir, 'notify-choices');
    check((await page.locator('[role="switch"]:visible').count()) >= 3, 'the optional news can be switched off one by one');
    check(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-500));
    fail++;
  } finally {
    sql(`DELETE FROM notifications WHERE type='harness'`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
