// App flow (customer): with Cashfree switched on (keys + options) the checkout offers "ऑनलाइन (UPI / कार्ड / नेटबैंकिंग)";
// old UPI only when the server says so. v2 P4. Needs one item in the server cart of FB_PHONE.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  try {
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(process.env.FB_TEST_OTP);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    await page.locator('[role="tab"]:visible', { hasText: 'कार्ट' }).first().click();
    await page.waitForTimeout(2500);
    await page.locator(':text-matches("सामान · आगे बढ़ें"):visible').last().click();
    await page.waitForTimeout(4000);
    // v2 P8c — wallet money (referral reward etc.) is used by default; switch it off to see the payment choices
    const sw = page.locator('[role="switch"][aria-label*="वॉलेट"]:visible');
    if (await sw.count()) {
      check(await sw.first().isChecked(), 'wallet used by default (balance > 0)');
      await sw.first().click();
      await page.waitForTimeout(1500);
    }
    const body = await texts();
    check(/ऑनलाइन \(UPI \/ कार्ड \/ नेटबैंकिंग\)/.test(body), 'checkout offers online payment (Cashfree)');
    const m = await fetch(`${process.env.FB_API_LOCAL}/v1/payments/methods`).then((r) => r.json());
    check(/UPI \(तुरंत भुगतान\)/.test(body) === Boolean(m.data?.upi), `old UPI shown exactly when the server says so (upi=${m.data?.upi})`);
    await page.locator(':text-is("ऑनलाइन (UPI / कार्ड / नेटबैंकिंग)"):visible').first().click();
    await page.waitForTimeout(800);
    check(/भुगतान पक्का होते ही ऑर्डर पक्का होगा/.test(await texts()), 'online note shown when chosen');
    await shot(page, dir, 'checkout-online');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) console.log('   errors:', errors.map((e) => String(e).slice(0, 200)));
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
