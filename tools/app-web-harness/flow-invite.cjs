// App flow (customer, v2 P8c): the app opened with an invite link https://…/r/CODE → the code is kept on the device,
// the funnel counts the open, and the OTP screen shows it filled in (an existing account just logs in; invite cleared).
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  // someone else's code (not the one logging in)
  const code = sql(`SELECT referral_code FROM users WHERE referral_code IS NOT NULL AND phone NOT LIKE '%${phone.slice(-10)}' ORDER BY id LIMIT 1`);
  sql(`DELETE FROM referral_events WHERE event='LINK_OPEN' AND created_at > NOW() - INTERVAL 1 DAY`);
  const { browser, page, errors } = await openApp({ path: `/r/${code}` });
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    await page.waitForTimeout(3000);
    const kept = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.includes('fb.invite.v1'))?.[1] ?? '');
    check(kept.includes(code) && kept.includes('LINK'), 'invite code kept on the device');
    const opens = Number(sql(`SELECT COUNT(*) FROM referral_events WHERE event='LINK_OPEN' AND created_at > NOW() - INTERVAL 5 MINUTE`));
    check(opens >= 1, 'funnel counted the link open');
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    const body = await texts();
    const vals = await page.locator('input:visible').evaluateAll((els) => els.map((e) => e.value));
    await shot(page, dir, 'otp-invite');
    check(body.includes('दोस्त का रेफरल कोड'), 'referral field on OTP screen');
    check(vals.includes(code), 'code filled in from the link');
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const after = await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('fb.invite.v1')));
    check(!after, 'invite cleared after sign-in');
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
