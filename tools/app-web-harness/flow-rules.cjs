// App flow (admin): login → Menu → COD off times → add 20:00–22:00 → listed → remove → gone.
// Then Villages → a village's rules are shown with "From above" boxes. v2 P2.5a (A30/A31).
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
    step('staff home: ' + (await texts()).slice(0, 200));
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    step('menu: ' + (await texts()).slice(0, 900));
    await page.getByText(/^COD off times$/).first().click();
    await page.waitForTimeout(2500);
    const boxes = page.locator('input:visible:not([type=checkbox])');
    await boxes.nth(0).fill('20:00');
    await boxes.nth(1).fill('22:00');
    await page.getByText('Add window', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    check(body.includes('20:00 – 22:00'), 'window added and listed');
    await shot(page, dir, 'cod_windows');
    page.once('dialog', (d) => d.accept());
    await page.getByText('Remove', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(!body.includes('20:00 – 22:00'), 'window removed');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(overflow <= 0, `no horizontal overflow (${overflow})`);
    await page.locator('[aria-label="Back"], [aria-label="पीछे"]').first().click().catch(() => page.goBack());
    await page.waitForTimeout(1500);
    await page.getByText(/^Villages$/).last().click();
    await page.waitForTimeout(3000);
    body = await texts();
    check(body.includes('Delivery time (min)') && body.includes('Save rules'), 'village rules editable in the app');
    await shot(page, dir, 'villages_rules');
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
