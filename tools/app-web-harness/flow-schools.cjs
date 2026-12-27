// App flow (v2 P9b-2): customer → Home "स्कूल और कोचिंग" → list → detail → "पूछताछ करें" (help chat has the question)
// → "अपना स्कूल जोड़ें" form → sent (DB PENDING); admin → Menu → Schools & coaching → Approve. FB_ROLE customer|admin.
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
  const login = async () => {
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
  };
  try {
    await page.waitForTimeout(2500);
    if (role === 'admin') {
      await login();
      const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
      if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
      const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
      if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
      await page.getByText('Schools & coaching', { exact: true }).first().click();
      await page.waitForTimeout(3000);
      const body = await texts();
      await shot(page, dir, 'schools-admin');
      check(body.includes('हार्नेस विद्यालय'), 'pending listing shown');
      const card = page.getByText(/हार्नेस विद्यालय/).first().locator('xpath=ancestor::div[.//*[text()="Approve"]][1]');
      await card.getByText('Approve', { exact: true }).first().click();
      await page.waitForTimeout(2500);
      check(sql(`SELECT status FROM listings WHERE name='हार्नेस विद्यालय'`) === 'APPROVED', 'approved in DB');
    } else {
      sql(`DELETE FROM listings WHERE name='हार्नेस विद्यालय'`);
      await login();
      await page.getByRole('tab', { name: /होम/ }).or(page.getByRole('link', { name: /होम/ })).first().click().catch(() => {});
      await page.waitForTimeout(2500);
      await page.mouse.wheel(0, 20000);
      await page.waitForTimeout(1500);
      await page.getByText('स्कूल-कोचिंग', { exact: true }).first().click();
      await page.waitForTimeout(2500);
      let body = await texts();
      check(body.includes('स्कूल / कोचिंग रजिस्ट्रेशन'), 'schools screen');
      const any = sql(`SELECT slug FROM listings WHERE status='APPROVED' LIMIT 1`);
      if (any) {
        const name = sql(`SELECT name FROM listings WHERE slug='${any}'`);
        await page.getByText(name, { exact: true }).first().click();
        await page.waitForTimeout(2500);
        await page.getByText('पूछताछ करें', { exact: true }).first().click();
        await page.waitForTimeout(2500);
        const v = await page.locator('textarea:visible, input:visible').last().inputValue().catch(() => '');
        check(v.includes(name), 'help chat has the question typed in');
        await page.goBack().catch(() => {});
        await page.waitForTimeout(800);
        await page.goBack().catch(() => {});
        await page.waitForTimeout(1500);
      }
      await page.getByText('स्कूल / कोचिंग रजिस्ट्रेशन', { exact: true }).first().click();
      await page.waitForTimeout(2500);
      await page.getByLabel('नाम', { exact: true }).fill('हार्नेस विद्यालय');
      await page.getByLabel('गाँव / जगह का नाम').fill('गुरा');
      await page.getByLabel('पता', { exact: true }).last().fill('गुरा पंचायत भवन के पास');
      await page.getByLabel('कक्षाएँ').fill('1 से 5');
      await page.getByText('जाँच के लिए भेजें', { exact: true }).click();
      await page.waitForTimeout(2500);
      body = await texts();
      await shot(page, dir, 'schools-add');
      check(sql(`SELECT CONCAT(kind,'|',status) FROM listings WHERE name='हार्नेस विद्यालय'`) === 'SCHOOL|PENDING', 'sent (DB)');
      check(body.includes('जाँच हो रही है'), 'shown under review');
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
