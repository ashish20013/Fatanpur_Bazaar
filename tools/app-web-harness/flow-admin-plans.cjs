// App flow (admin): Menu → Plans → the plans the admin made (items, on sale) → editor opens with items →
// Refunds due tab. v2 P5d.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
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
    await page.locator('input:visible').first().fill(process.env.FB_TEST_OTP);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    await page.getByText('Plans (weekly/monthly)', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    console.log('→ plans: ' + body.slice(0, 300));
    check(/Weekly \/ monthly plans/.test(body), 'admin plans screen');
    check(/सब्ज़ी साप्ताहिक/.test(body) && /On sale/.test(body), 'plans with status');
    check(/आलू × 1/.test(body), 'items listed');
    await page.getByText('Edit', { exact: true }).first().click();
    await page.waitForTimeout(1000);
    body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    check(/Items in every delivery/.test(body) && /Save plan/.test(body), 'editor opens');
    await shot(page, dir, 'admin_plans');
    await page.getByText('Refunds due', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    check(/Nothing here|to return/.test(body), 'refunds tab loads');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) console.log('errors: ' + errors.join(' | '));
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
