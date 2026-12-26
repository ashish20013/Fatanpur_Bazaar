// App flow (v2 P9c): admin → Menu → Escalations → chart, per-kind totals, open filter. Sandbox data.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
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
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    await page.getByText('Escalations', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    let body = await texts();
    await shot(page, dir, 'escalations');
    check(body.includes('Order waiting for a rider') && body.includes('Shop not packing'), 'legend + kinds');
    check(/Escalated \d+ · open \d+/.test(body), 'per-kind totals');
    await page.getByText('Only open', { exact: true }).click();
    await page.waitForTimeout(2000);
    body = await texts();
    check(body.includes('Still waiting') || body.includes('Nothing is waiting'), 'open filter');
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
