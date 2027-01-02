// App flow: every staging test account (test-accounts.ts) signs in and gets his own panel; a manager's menu holds only what he was
// given and every line of it opens. Sandbox only.  ONLY=1,13 for some of them.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const WHO = { 1: ['global-admin', /Dashboard|डैशबोर्ड/], 2: ['supervisor', /Dashboard|डैशबोर्ड/], 3: ['rider', /ड्यूटी|डिलीवरी/], 4: ['customer', /प्रोफ़ाइल/], 5: ['outside-rider', /सवारी/], 6: ['shop', /गुप्ता किराना/], 7: ['doctor', /नीलम|सलाह/], 8: ['worker', /काम/], 9: ['medstore', /जनता मेडिकल/], 10: ['lab', /सोनी पैथोलॉजी/], 11: ['hospital', /मिश्रा हॉस्पिटल/], 12: ['care', /Dashboard|डैशबोर्ड/], 13: ['manager', /Dashboard|डैशबोर्ड/] };
const only = process.env.ONLY?.split(',');
const WRONG = /अनुमति नहीं|कुछ गड़बड़|कुछ गलत|Something went wrong|not allowed to|FORBIDDEN/;
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  for (const [k, [name, expect]] of Object.entries(WHO)) {
    if (only && !only.includes(k)) continue;
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    const { browser, page, errors } = await openApp({ gps: { lat: 25.7441, lng: 81.957, accuracy: 9 } });
    const tap = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).last().click();
    const text = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    try {
      await page.waitForTimeout(1800); await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click(); await tap('लॉगिन करें'); await page.waitForTimeout(900);
      await page.locator('input:visible').first().fill('60000000' + k.padStart(2, '0')); await tap(/OTP भेजें/); await page.waitForTimeout(1800); await page.locator('input:visible').first().fill(otp); await tap(/लॉगिन करें|आगे बढ़ें|सत्यापित/); await page.waitForTimeout(3200);
      const later = page.getByText('बाद में', { exact: true }); if (await later.count()) { await later.first().click(); await page.waitForTimeout(700); }
      const own = page.getByText(/स्टाफ़ के रूप में लॉगिन करें|अपना पैनल|दुकान खोलें|पैनल खोलें/).filter({ visible: true }); if (await own.count()) await own.first().click(); await page.waitForTimeout(3000);
      const t = await text(); await shot(page, dir, `role-${name}`); check(expect.test(t) && !WRONG.test(t), `${name}: ${expect.test(t) ? 'his own panel' : t.slice(0, 160)}${WRONG.test(t) ? ' — ' + WRONG.exec(t)[0] : ''}`);
      if (k === '13' || k === '1') {
        const menu = async () => { await page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByLabel(/^(Menu|मेनू)/)).filter({ visible: true }).last().click(); await page.waitForTimeout(700); };
        await menu(); await shot(page, dir, `role-${name}-menu`);
        // a real alert ("nobody has taken this order") may cover the menu
        await page.addLocatorHandler(page.getByText('किसी डिलीवरी बॉय को नहीं दिया गया'), async () => { await page.getByLabel('बंद करें').filter({ visible: true }).last().click(); });
        const labels = (await page.locator('[data-testid^="menu-"]').evaluateAll((a) => a.map((x) => x.getAttribute('data-testid')))); const bad = [];
        for (const id of labels) { errors.length = 0; await page.locator(`[data-testid="${id}"]`).filter({ visible: true }).last().click(); await page.waitForTimeout(1300); const b = await text(); const e = errors.filter((x) => /40[03]|50\d|page/i.test(x) && !/404/.test(x)); if (WRONG.test(b) || e.length) bad.push(`${id} ${WRONG.exec(b)?.[0] ?? ''} ${e[0] ?? ''}`); await page.goBack(); await page.waitForTimeout(500); if (!(await page.locator(`[data-testid="${id}"]`).filter({ visible: true }).count())) await menu(); }
        check(labels.length > 10 && !bad.length, `${name}: ${labels.length} menu pages open ${bad.join(' ; ')}`);
      }
    } catch (e) { check(false, `${name}: ${String(e).slice(0, 200)}`); await shot(page, dir, `role-${name}`); }
    await browser.close();
  }
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
