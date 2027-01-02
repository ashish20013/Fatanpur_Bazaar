// C316 — after the login he stands where he pressed "login": a product, a category, the form that asked for it, the tab he was on;
// staff who choose shopping too. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_TEST_OTP: otp, FB_CUSTOMER_PHONE: cus, FB_ADMIN_PHONE: adm } = process.env;
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const { browser, page, errors } = await openApp();
  const vis = (l) => l.filter({ visible: true });
  const go = async (path) => { await page.goto('http://127.0.0.1:5174' + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(1800); };
  const at = () => new URL(page.url()).pathname + new URL(page.url()).search;
  const login = async (phone) => {
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await vis(page.locator('input')).last().fill(phone);
    await vis(page.getByText(/OTP भेजें/)).last().click();
    await page.waitForTimeout(2000);
    await vis(page.locator('input')).last().fill(otp);
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click();
    await page.waitForTimeout(3500);
  };
  const slug = sql("SELECT slug FROM products WHERE item_type='PRODUCT' AND is_available=1 AND stock_qty>0 AND buy_enabled=1 AND id NOT IN (SELECT product_id FROM product_variants WHERE is_active=1) ORDER BY sold_count DESC LIMIT 1");
  const name = sql(`SELECT name FROM products WHERE slug='${slug}'`);
  try {
    // from a product, by its "buy" button
    await go(`/product/${slug}`);
    const where = at();
    await vis(page.getByText(/^(खरीदें|कार्ट में डालें)$/)).first().click();
    await page.waitForTimeout(1200);
    check(at().startsWith('/login'), 'buy without an account → login ' + at());
    await login(cus);
    check(at() === where && (await page.getByText(name).count()) > 0, `back on the product ${at()}`);
    await shot(page, dir, 'login-back-1');
    check((await vis(page.getByPlaceholder('000000')).count()) === 0, 'no login page left on the screen');
    await vis(page.getByRole('button', { name: /back|वापस|पीछे/i })).first().click({ timeout: 3000 }).catch(() => undefined); await page.waitForTimeout(800);
    check(!/login|otp/i.test(at()), 'back does not walk into the login: ' + at());

    // from the profile tab
    await go('/');
    const tab = (re) => vis(page.getByRole('tab', { name: re }).or(page.getByRole('link', { name: re }))).last().click();
    await tab(/प्रोफ़ाइल/); await page.waitForTimeout(1000);
    const prof = at();
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click(); await page.waitForTimeout(1000);
    await login(cus);
    check(at() === prof, `from the profile tab → the profile tab ${at()} (was ${prof})`);

    // a screen nobody can see without an account asked for the login
    await go('/');
    await page.evaluate(() => globalThis.__fbOpen('/mera/csc')); await page.waitForTimeout(1500);
    check(at().startsWith('/login'), 'a form that needs an account → login ' + at());
    await login(cus);
    check((await page.getByText(/CSC|जन सेवा/).count()) > 0 && !at().startsWith('/login'), 'then that form opens: ' + at());
    await shot(page, dir, 'login-back-2');

    // staff who choose shopping
    await go(`/product/${slug}`);
    await vis(page.getByText(/^(खरीदें|कार्ट में डालें)$/)).first().click(); await page.waitForTimeout(1200);
    await login(adm);
    await vis(page.getByText(/ग्राहक के रूप में/)).last().click(); await page.waitForTimeout(2500);
    check((await vis(page.getByText(name)).count()) > 0, `staff → shopping → the same product ${at()}`);
    await shot(page, dir, 'login-back-3');
    check(!errors.filter((e) => !/Failed to load/.test(e)).length, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 400)); await shot(page, dir, 'login-back-err'); fail++;
  }
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
