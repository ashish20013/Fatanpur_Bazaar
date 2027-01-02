// C310 — pull a page down to read it again. The owner: every page of the menu. A customer: the pages of the shop and of "my account".
// A pull must ask the server again, end by itself and leave the page standing. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp } = require('./lib.cjs');
const { FB_PHONE: phone, FB_TEST_OTP: otp, FB_ROLE: role } = process.env;
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const { browser, page, errors } = await openApp();
  const vis = (l) => l.filter({ visible: true });
  const body = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const refused = [];
  page.on('response', (r) => r.status() >= 400 && refused.push(`${r.status()} ${new URL(r.url()).pathname}`));
  const asked = [];
  page.on('request', (r) => r.method() === 'GET' && r.url().includes('/v1/') && asked.push(new URL(r.url()).pathname.replace('/v1', '')));
  const ALWAYS = ['/content/settings', '/content/i18n', '/health'];
  const pull = async (name, own = true) => {
    const before = await body();
    asked.length = 0;
    const did = await page.evaluate(() => globalThis.__fbPull());
    await page.waitForTimeout(200);
    const turning = await page.evaluate(() => globalThis.__fbPulling());
    await page.waitForFunction(() => !globalThis.__fbPulling(), null, { timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    const ended = !(await page.evaluate(() => globalThis.__fbPulling()));
    const mine = asked.filter((u) => !ALWAYS.includes(u));
    const after = await body();
    const ok = did && turning && ended && asked.includes('/content/settings') && asked.includes('/content/i18n') && (!own || mine.length > 0) && after.length > before.length * 0.8;
    check(ok, `${name}: ${ok ? [...new Set(mine)].slice(0, 3).join(' ') || 'settings' : JSON.stringify({ did, turning, ended, mine, was: before.length, now: after.length })}`);
  };
  const tab = (re) => vis(page.getByRole('tab', { name: re }).or(page.getByRole('link', { name: re }))).last().click();
  const go = async (path) => { await page.goto('http://127.0.0.1:5174' + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); };
  const login = async () => {
    await page.waitForTimeout(1500);
    await tab(/प्रोफ़ाइल/);
    await page.waitForTimeout(1000);
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click();
    await page.waitForTimeout(1000);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2000);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(3500);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1000); }
    const as = page.getByText(role === 'customer' ? /ग्राहक के रूप में/ : /के रूप में लॉगिन करें/);
    if (await as.count()) { await as.first().click(); await page.waitForTimeout(2500); }
  };
  try {
    if (role !== 'customer') await login();

    if (role === 'admin') {
      await tab(/Menu|मेनू/);
      await page.waitForTimeout(1000);
      await pull('Menu', false);
      const pages = await page.locator('[data-testid^="menu-Admin"], [data-testid="menu-Reports"], [data-testid="menu-MyLock"]').evaluateAll((l) => l.map((e) => e.getAttribute('data-testid')));
      for (const id of pages) {
        await vis(page.getByTestId(id)).first().click();
        await page.waitForTimeout(1300);
        if (id === 'menu-AdminRoles') check(!(await page.evaluate(() => globalThis.__fbPull())), 'AdminRoles: nothing to read again, so no pull');
        else await pull(id.slice(5));
        if (id === 'menu-AdminAlerts') {
          const box = vis(page.locator('input')).first();
          const was = await box.inputValue();
          await box.focus();
          await page.keyboard.type('1');
          await page.waitForTimeout(300);
          check(await box.evaluate((e) => e === document.activeElement), 'AdminAlerts: typing keeps the field (the page is not built anew)');
          check(!(await page.evaluate(() => globalThis.__fbPull())) && (await box.inputValue()) !== was, 'AdminAlerts: no pull while something is typed and not saved');
        }
        await page.goBack();
        await page.waitForTimeout(500);
      }
    } else if (role === 'rider') {
      for (const re of [/कमाई|Earnings/, /इतिहास|History/]) { await tab(re); await page.waitForTimeout(1500); await pull(String(re)); }
    } else {
      const slug = sql("SELECT slug FROM products WHERE item_type='PRODUCT' AND is_available=1 AND stock_qty>5 ORDER BY id LIMIT 1");
      const cat = sql("SELECT c.slug FROM categories c JOIN products p ON p.category_id=c.id WHERE p.is_available=1 GROUP BY c.id ORDER BY COUNT(*) DESC LIMIT 1");
      await go(`/product/${slug}`);
      const price = sql(`SELECT price FROM products WHERE slug='${slug}'`);
      sql(`UPDATE products SET price=price+7 WHERE slug='${slug}'`);
      try {
        await pull('product');
        check((await body()).includes(String(Number(price) + 7)), 'product: the new price is there after the pull');
      } finally {
        sql(`UPDATE products SET price=${price} WHERE slug='${slug}'`);
      }
      await page.route('**/catalog/products/**', (r) => r.abort());
      const name = (await body()).slice(0, 4000);
      await page.evaluate(() => globalThis.__fbPull());
      await page.waitForTimeout(1200);
      check((await body()).length > name.length * 0.8, 'product: a pull without internet leaves the page as it was');
      await page.unroute('**/catalog/products/**');
      errors.length = 0; // the cut line above
      await go(`/c/${cat}`); await pull('category');
      await go('/dukan/fatanpur-bazaar'); await pull('shop');
      await go('/'); await login(); // a page load starts the browser app logged out
      await tab(/प्रोफ़ाइल/); await page.waitForTimeout(1500); await pull('profile');
      const mine = (t, c, who = 'customer_id') => sql(`SELECT t.${c} FROM ${t} t JOIN users u ON u.id=t.${who} WHERE u.phone LIKE '%${phone}' ORDER BY t.id DESC LIMIT 1`);
      const order = mine('orders', 'order_number');
      const deal = mine('deals', 'deal_number'); const med = mine('med_orders', 'med_number'); const care = mine('care_bookings', 'booking_no'); const bulk = mine('bulk_requests', 'bulk_number'); const sub = mine('subscriptions', 'sub_number', 'user_id');
      const pages = ['/mera/wallet', '/mera/refer', '/mera/plans', '/mera/sevayen', '/mera/dawa', '/mera/jaanch', '/mera/chats', order && `/mera/orders/${order}`, deal && `/mera/deals/${deal}`, med && `/mera/dawa/${med}`, care && `/mera/jaanch/${care}`, bulk && `/mera/bada-order/${bulk}`, sub && `/mera/plans/${sub}`];
      for (const p of pages.filter(Boolean)) {
        if (!(await page.evaluate((l) => globalThis.__fbOpen(l), p))) { console.log('  – no link', p); continue; }
        await page.waitForTimeout(1500);
        await pull(p);
      }
    }
    // a complaint's photo needs the login header, which a browser's <img> cannot send (the phone does)
    const real = refused.filter((u) => !u.includes('/files/complaints/'));
    const said = errors.filter((e) => !(e.includes('401') && real.length === 0));
    check(said.length === 0, `no page errors (${[...new Set([...said, ...real])].slice(0, 6).join(' | ')})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
