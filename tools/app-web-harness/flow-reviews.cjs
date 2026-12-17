// App flow (customer): a category → filter chips (4★ and up) narrow the list; a product → "सभी रिव्यू देखें"
// → Reviews screen with the star bars. v2 P3b-2. FB_CAT_TEXT = rail label of a category, FB_PRODUCT_Q = product with reviews.
const { readFileSync } = require('node:fs');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const step = (m) => console.log('→', m);
const otpFor = (p) => {
  if (process.env.FB_TEST_OTP) return process.env.FB_TEST_OTP;
  const lines = readFileSync(process.env.FB_OTP_LOG, 'utf8').trim().split('\n').reverse();
  const hit = lines.map((l) => l.split(' ')).find((x) => (x[1] || '').endsWith(p));
  if (!hit) throw new Error('no OTP in log');
  return hit[2];
};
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
    await page.locator('input:visible').first().fill(otpFor(phone));
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    step('after login: ' + (await texts()).slice(0, 160));
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asCustomer = page.getByText(/ग्राहक के रूप में/);
    if (await asCustomer.count()) { await asCustomer.first().click(); await page.waitForTimeout(2500); }
    const search = async (q) => {
      for (let i = 0; i < 3 && !(await page.getByRole('tab', { name: /होम|Home/ }).isVisible().catch(() => false)); i++) {
        await page.locator('[aria-label="Back"]:visible, [aria-label="पीछे"]:visible').first().click().catch(() => page.goBack());
        await page.waitForTimeout(1200);
      }
      await page.getByRole('tab', { name: /होम|Home/ }).or(page.getByRole('link', { name: /होम|Home/ })).first().click().catch(() => {});
      await page.waitForTimeout(1500);
      await page.locator('[role="search"]').first().click();
      await page.waitForTimeout(1200);
      await page.locator('input[placeholder^="क्या ढूंढ रहे हैं"]').fill(q);
      await page.waitForTimeout(2500);
    };
    await page.getByText(process.env.FB_CAT_TEXT || 'फल-सब्ज़ी', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    const leafs = page.locator(':text-is("सब्ज़ियाँ"):visible');
    if (await leafs.count()) { await leafs.first().click(); await page.waitForTimeout(2500); }
    let body = await texts();
    check(/4★ और ऊपर/.test(body) && /₹50 तक/.test(body), 'filter chips on the list');
    const before = await page.locator(':text-is("खरीदें"):visible, :text-is("2 विकल्प"):visible').count();
    await page.locator(':text-is("4★ और ऊपर"):visible').first().click();
    await page.waitForTimeout(2500);
    const after = await page.locator(':text-is("खरीदें"):visible, :text-is("2 विकल्प"):visible').count();
    check(after < before && after >= 1, `4★ filter narrows the list (${before} → ${after})`);
    await shot(page, dir, 'filters');
    await search(process.env.FB_PRODUCT_Q || 'आलू');
    await page.locator(`:text-is("${process.env.FB_PRODUCT_Q || 'आलू'}"):visible`).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/सभी रिव्यू देखें \(5\)/.test(body), 'product shows "सभी रिव्यू देखें (5)"');
    await page.locator(':text-matches("सभी रिव्यू देखें"):visible').first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/सभी रिव्यू/.test(body) && /4\.4/.test(body) && /ताज़ा आलू/.test(body), 'reviews screen: average, bars, comments');
    await shot(page, dir, 'reviews');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
