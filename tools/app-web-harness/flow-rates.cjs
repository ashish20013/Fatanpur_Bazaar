// App flow (v2 P9a): admin → Menu → "Today's rates" → Mandi → add Wheat → type rate → save (DB + history);
// customer → Home "आज के भाव" → board shows the rate. FB_ROLE admin|customer. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const role = process.env.FB_ROLE;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    await page.waitForTimeout(2500);
    if (role === 'admin') {
      sql(`DELETE h FROM rate_history h JOIN rate_items i ON i.id=h.item_id WHERE i.name_en='Harness wheat'`);
      sql(`DELETE FROM rate_items WHERE name_en='Harness wheat'`);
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
      await page.getByText("Today's rates", { exact: true }).first().click();
      await page.waitForTimeout(3000);
      await page.getByRole('tab', { name: 'Mandi crop rates' }).first().click();
      await page.waitForTimeout(800);
      let body = await texts();
      check(/Switched off|Live:/.test(body), 'board state shown');
      const fields = page.locator('input:visible');
      const n = await fields.count();
      // the four "add item" fields are the last four inputs
      await fields.nth(n - 4).fill('हार्नेस गेहूँ');
      await fields.nth(n - 3).fill('Harness wheat');
      await fields.nth(n - 2).fill('क्विंटल');
      await fields.nth(n - 1).fill('quintal');
      await page.getByText('Add', { exact: true }).last().click();
      await page.waitForTimeout(2500);
      check(sql(`SELECT COUNT(*) FROM rate_items WHERE name_en='Harness wheat' AND is_active=1`) === '1', 'item added');
      const card = page.getByText('हार्नेस गेहूँ · Harness wheat', { exact: true }).locator('xpath=ancestor::div[.//input][1]');
      await card.locator('input').first().fill('2450.50');
      await page.waitForTimeout(400);
      await page.getByText(/Save today's rates/).first().click();
      await page.waitForTimeout(2500);
      body = await texts();
      await shot(page, dir, 'rates-admin');
      check(sql(`SELECT rate FROM rate_items WHERE name_en='Harness wheat'`) === '2450.50', 'rate saved');
      check(sql(`SELECT COUNT(*) FROM rate_history h JOIN rate_items i ON i.id=h.item_id WHERE i.name_en='Harness wheat'`) === '1', 'history row');
      check(body.includes('₹2450.50'), 'new rate shown');
    } else {
      const was = sql(`SELECT value FROM settings WHERE \\\`key\\\`='feature_mandi_rates_enabled'`);
      if (was !== '1') {
        sql(`UPDATE settings SET value='1' WHERE \\\`key\\\`='feature_mandi_rates_enabled'`);
        await page.waitForTimeout(62000); // the API keeps settings for 60 s
      }
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(4000);
      await page.mouse.wheel(0, 20000);
      await page.waitForTimeout(1500);
      let body = await texts();
      check(body.includes('खेती-मंडी भाव'), 'home shows the one rates category');
      await page.getByText('खेती-मंडी भाव', { exact: true }).first().click();
      await page.waitForTimeout(2500);
      body = await texts();
      await shot(page, dir, 'rates-customer');
      check(body.includes('हार्नेस गेहूँ') && body.includes('₹2,450.5'), 'board lists the rate');
      check(body.includes('प्रति क्विंटल') && body.includes('खेती के भाव'), 'unit shown, farm rates on the same screen');
      const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(w <= 0, 'no horizontal scroll');
    }
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
