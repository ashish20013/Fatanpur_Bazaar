// C304 — the login code fills itself: app (SMS the phone was allowed to read, code copied in WhatsApp) and website (paste button).
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const WEB = process.env.FB_WEB || 'http://127.0.0.1:3001';
const phone = process.env.FB_PHONE;
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const { browser, page, errors } = await openApp();
  try {
    const vis = (l) => l.filter({ visible: true });
    const box = () => vis(page.getByPlaceholder('000000')).last();
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await page.waitForTimeout(1500);
    // copied before the code was asked for: somebody else's business
    await page.evaluate(() => { globalThis.__FB_COPIED__ = { at: Date.now(), text: '999999' }; });
    await vis(page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ }))).last().click(); await page.waitForTimeout(900);
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click(); await page.waitForTimeout(900);
    await vis(page.locator('input')).first().fill(phone);
    await vis(page.getByText(/OTP भेजें/)).first().click(); await page.waitForTimeout(2000);
    check((await box().getAttribute('autocomplete')) === 'sms-otp' || (await box().getAttribute('autocomplete')) === 'one-time-code', 'the keyboard is told that this is a code');
    const back = () => page.evaluate(() => { for (const v of ['hidden', 'visible']) { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); } });
    await back(); await page.waitForTimeout(900);
    check((await box().inputValue()) === '', 'what was copied earlier is not touched');
    await page.evaluate(() => globalThis.__fbSms('246810 is your OTP. Help 6000000001'));
    await page.waitForTimeout(400);
    check((await box().inputValue()) === '246810', 'the SMS fills the code');
    await shot(page, dir, 'otp-app');
    await page.evaluate(() => { globalThis.__FB_COPIED__ = { at: Date.now(), text: 'ghar ka pata 230301' }; });
    await back(); await page.waitForTimeout(900);
    check((await box().inputValue()) === '246810', 'other copied text is left alone');
    await page.evaluate(() => { globalThis.__FB_COPIED__ = { at: Date.now(), text: '135790' }; });
    await back(); await page.waitForTimeout(900);
    check((await box().inputValue()) === '135790', 'the code copied in WhatsApp is there on coming back');
    check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, '360 fits');
    check(!errors.filter((e) => !/Failed to load/.test(e)).length, `no page errors ${errors.slice(0, 2).join(' | ')}`);

    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const w = await ctx.newPage(); const bad = [];
    w.on('pageerror', (e) => bad.push(String(e).slice(0, 160)));
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await w.goto(`${WEB}/login`); await w.getByLabel(/मोबाइल नंबर/).fill(phone); await w.getByRole('button', { name: /OTP भेजें/ }).click();
    const otp = w.getByLabel('OTP', { exact: true }); await otp.waitFor();
    check((await otp.getAttribute('autocomplete')) === 'one-time-code', 'website: the browser may fill it');
    const paste = w.getByRole('button', { name: 'कॉपी किया हुआ कोड डालें' });
    await w.evaluate(() => navigator.clipboard.writeText('ram ram')); await paste.click(); await w.waitForTimeout(300);
    check((await otp.inputValue()) === '' && (await w.getByText(/कॉपी किया हुआ कोड नहीं मिला/).count()) === 1, 'website: nothing to paste is said plainly');
    await w.evaluate(() => navigator.clipboard.writeText('135 790')); await paste.click(); await w.waitForTimeout(300);
    check((await otp.inputValue()) === '135790', 'website: one press puts the copied code in');
    check((await w.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'website: 360 fits');
    check(!bad.length, `website: no page errors ${bad.join(' | ')}`);
    await w.screenshot({ path: `${dir}/otp-web.png` });
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 400)); await shot(page, dir, 'otp-err'); fail++;
  }
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
