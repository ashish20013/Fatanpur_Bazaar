// App flow (customer): checkout shows "कब चाहिए" with the slots the server allows; picking "2 घंटे में" is kept. v2 P5a.
// Needs one item in the server cart of FB_PHONE and a serviceable address.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const quotes = [];
  page.on('request', (r) => { if (/\/orders\/quote$/.test(r.url())) quotes.push(r.postData() || ''); });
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
    // the cart bar is on every screen: "आगे बढ़ें" → cart → "आगे बढ़ें" → checkout
    for (let i = 0; i < 3 && !/कब चाहिए|भुगतान का तरीका/.test(await texts()); i++) {
      await page.getByText(/^आगे बढ़ें/).filter({ visible: true }).last().click();
      await page.waitForTimeout(3500);
    }
    let body = await texts();
    check(/कब चाहिए/.test(body), 'checkout asks "कब चाहिए"');
    check(/30–60 मिनट/.test(body) && /2 घंटे में/.test(body), 'standard slots offered');
    await page.locator(':text-is("2 घंटे में"):visible').first().click();
    await page.waitForTimeout(3000);
    const last = quotes[quotes.length - 1] || '';
    check(/"slotId":2\b/.test(last), `quote asked for slot 2 (${last.slice(0, 120)})`);
    const on = await page.locator('[aria-checked="true"]:visible', { hasText: '2 घंटे में' }).count() + await page.locator('[aria-selected="true"]:visible', { hasText: '2 घंटे में' }).count();
    check(on > 0, '"2 घंटे में" stays chosen');
    await shot(page, dir, 'checkout-slots');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) console.log('   errors:', errors);
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
