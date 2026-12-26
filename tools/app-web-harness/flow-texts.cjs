// App flow (owner): login as the GLOBAL admin → Menu → Text / शब्द → search a line → change the Hindi
// text → saved + marked "changed" → Reset → original back. v2 P2.4 (A32).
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
    await page.getByText(/^Text \/ शब्द \(owner\)$/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill('bag.open');
    await page.waitForTimeout(2000);
    await shot(page, dir, 'texts_search');
    const boxes = page.locator('input:visible');
    check((await boxes.nth(1).inputValue()) === 'थैला खोलें', 'search finds bag.open with its Hindi default in the box');
    await boxes.nth(1).fill('थैला देखें');
    await page.getByText('Save', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    check(body.includes('Saved.') && body.includes('changed') && body.includes('Original: थैला खोलें'), 'saved, marked changed, original shown');
    await shot(page, dir, 'texts_saved');
    await page.getByText('Reset', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes('Back to the original.') && !body.includes('Original: थैला खोलें'), 'reset brings the original back');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(overflow <= 0, `no horizontal overflow (${overflow})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
