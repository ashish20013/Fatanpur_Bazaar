// App flow (v2 P9e): "दूसरे बाज़ार से खरीदें" — switch off → no chip; switch on + https link → chip on Home, tap opens that
// link outside the app. Sandbox only; the switch and the link go back to off/empty afterwards.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const LINK = 'https://example.com/bazaar';
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const set = (on) => sql(`UPDATE settings SET value='${on ? 1 : 0}' WHERE \\\`key\\\`='feature_other_bazaar_enabled'; UPDATE settings SET value='${on ? LINK : ''}' WHERE \\\`key\\\`='other_bazaar_url'`);
  const label = 'दूसरे बाज़ार से खरीदें';
  try {
    set(false);
    await new Promise((r) => setTimeout(r, 61000)); // the API keeps settings for 60 s
    let { browser, page, errors } = await openApp();
    await page.getByText('सभी गाँव').first().waitFor({ timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500);
    check((await page.getByText(label).count()) === 0, 'switch off: no chip on Home');
    await browser.close();

    set(true);
    await new Promise((r) => setTimeout(r, 61000));
    ({ browser, page, errors } = await openApp());
    const chip = page.getByText(label).first();
    await chip.waitFor({ timeout: 20000 }).catch(() => {});
    check(await chip.isVisible().catch(() => false), 'switch on: chip on Home');
    await chip.scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, dir, 'other-bazaar-home');
    const [popup] = await Promise.all([page.context().waitForEvent('page', { timeout: 10000 }).catch(() => null), chip.click()]);
    const opened = popup ? popup.url() : page.url();
    check(opened.startsWith(LINK), `tap opens the owner's link (${opened.slice(0, 60)})`);
    check(errors.filter((e) => !/example\.com/.test(e)).length === 0, `no console errors (${errors.length})`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    set(false);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
