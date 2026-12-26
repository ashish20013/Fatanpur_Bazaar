// App flow (customer): login → प्रोफ़ाइल → "रोज़ का प्लान" → plan with every-N-days choices and morning/evening →
// pick "एक दिन छोड़कर" + शाम → buy → plan waits for payment (no gateway in the sandbox) → "मेरे प्लान". v2 P5d.
// OTP: FB_TEST_OTP (staging) — or FB_OTP_LOG=<path to otp-dev.log> for a local API (FB_API_LOCAL).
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
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    await page.getByText('प्रोफ़ाइल', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    await page.getByText('रोज़ का प्लान', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    step('plans: ' + body.slice(300, 900));
    check(/साप्ताहिक \/ मासिक प्लान/.test(body), 'plans screen');
    check(/सब्ज़ी साप्ताहिक/.test(body), 'admin-made plan listed');
    check(/रोज़/.test(body) && /एक दिन छोड़कर/.test(body) && /2 दिन छोड़कर/.test(body), 'every-N-days choices');
    check(/सुबह ·/.test(body) && /शाम ·/.test(body), 'morning / evening');
    await page.getByText('एक दिन छोड़कर', { exact: true }).first().click({ timeout: 8000 }).catch((e) => step('gapclick ' + String(e).slice(0, 200)));
    await page.getByText(/^शाम ·/).first().click();
    await page.waitForTimeout(500);
    body = await texts();
    check(/प्लान लें · ₹480/.test(body), 'price follows the choice (4 × ₹120)');
    await shot(page, dir, 'plans');
    await page.getByText(/प्लान लें · ₹480/).first().click();
    await page.waitForTimeout(4000);
    body = await texts();
    step('after buy: ' + body.slice(0, 300));
    check(/भुगतान बाकी/.test(body), 'plan made, waiting for payment');
    check(/एक दिन छोड़कर · शाम/.test(body), 'choices saved');
    check(/प्लान बंद करें/.test(body), 'stop button');
    await shot(page, dir, 'plan_detail');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(overflow <= 0, `no horizontal overflow (${overflow})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) step('errors: ' + errors.join(' | '));
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
