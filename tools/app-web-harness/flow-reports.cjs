// App flow (admin): Menu → Reports → sales by village (5 orders) → Finance tab shows money in + waiting. v2 P4b.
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
    await page.locator(':text-matches("^Reports"):visible').first().click();
    await page.waitForTimeout(3500);
    let body = await texts();
    await shot(page, dir, 'reports_open');
    if (!/Total/.test(body)) console.log('   screen:', body.slice(0, 400));
    check(/Total 5 orders · ₹225\.00 \(delivered only\)/.test(body), `sales total (${(body.match(/Total[^)]*\)/) || [''])[0]})`);
    await page.locator(':text-is("Village"):visible').first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/Koyam/.test(body) && /Gura/.test(body), 'by village: Koyam, Gura');
    await shot(page, dir, 'reports_village');
    await page.locator(':text-is("Finance"):visible').first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    check(/Money still waiting/.test(body) && /Money in/.test(body) && /COD/.test(body), 'finance: waiting + money in');
    await shot(page, dir, 'reports_finance');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) console.log('   errors:', errors);
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
