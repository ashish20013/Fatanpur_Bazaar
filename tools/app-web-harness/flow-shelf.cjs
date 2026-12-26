// App flows (v2 P11a, A44). FB_ROLE=customer: past orders (sandbox rows) → the owner works the rows out → Home shows "आपके लिए"
// → add from it → a guest never sees it. FB_ROLE=admin: Menu → "For you row" → add a season → work it out. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_CUSTOMER_PHONE: cus, FB_ADMIN_PHONE: adm, FB_TEST_OTP: otp, FB_ROLE: role } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body, method } = {}) => (await fetch(API + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const token = async (p) => { await j('/auth/otp/send', { body: { phone: p } }); return (await j('/auth/otp/verify', { body: { phone: p, otp } })).data.accessToken; };
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}'`);
  const clean = () => sql(`DELETE i FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.order_number LIKE 'FB-SHELF%'; DELETE FROM orders WHERE order_number LIKE 'FB-SHELF%'; DELETE FROM shelf_season_products WHERE season_id IN (SELECT id FROM shelf_seasons WHERE label_en='Harness'); DELETE FROM shelf_seasons WHERE label_en='Harness'`);
  clean();
  const goods = sql(`SELECT p.id, p.name_hi FROM products p JOIN categories c ON c.id=p.category_id WHERE p.is_available=1 AND p.stock_qty>5 AND p.buy_enabled=1 AND p.item_type='PRODUCT' AND p.is_regulated=0 AND p.prescription_required=0 AND c.vertical='GROCERY' AND p.id NOT IN (SELECT i.product_id FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.customer_id=${cid} AND o.placed_at > NOW() - INTERVAL 30 DAY) ORDER BY p.id LIMIT 6`).split('\n').map((l) => l.split('\t'));
  const addr = sql(`SELECT id FROM addresses WHERE user_id=${cid} AND deleted_at IS NULL LIMIT 1`);
  for (const [n, ago] of [[1, 40], [2, 20]]) {
    sql(`INSERT INTO orders (order_number, customer_id, address_id, order_type, status, items_total, delivery_fee, visiting_charge, discount, wallet_used, grand_total, payment_method, payment_status, ship_name, ship_phone, ship_line1, ship_village, requires_prescription, placed_at) VALUES ('FB-SHELF-${n}', ${cid}, ${addr}, 'DELIVERY', 'DELIVERED', 60, 0, 0, 0, 0, 60, 'COD', 'PAID', 'H', '0', 'x', 'Koyam', 0, NOW() - INTERVAL ${ago} DAY)`);
    const oid = sql(`SELECT id FROM orders WHERE order_number='FB-SHELF-${n}'`);
    for (const [id] of goods.slice(0, 4)) sql(`INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total) VALUES (${oid}, ${id}, 'h', 10, 1, 10)`);
  }
  const at = await token(adm);
  await j('/admin/settings', { token: at, method: 'PUT', body: { changes: { feature_smart_shelf_enabled: '1' }, confirm: true } });
  const { browser, page, errors } = await openApp();
  try {
    if (role === 'customer') {
      const r = await j('/admin/shelf/recompute', { token: at, body: {} });
      check(r.data?.customers >= 1, `rows worked out (${JSON.stringify(r.data ?? r.error).slice(0, 80)})`);
      check(await page.getByText('आपके लिए', { exact: true }).count() === 0, 'a guest does not see the row');
    }
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    await page.waitForTimeout(1500);
    const tab = (n) => page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n })).first();
    await tab(/प्रोफ़ाइल/).click();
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
    if (role === 'customer') {
      await tab(/होम/).click();
      const all = page.getByLabel(/आपके लिए/).or(page.getByText('सब देखें', { exact: true }));
      check(await all.first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'Home has his own row');
      const body = await page.locator('body').innerText();
      check(goods.slice(0, 4).every(([, n]) => body.includes(n)), `his own goods are in it (${goods.slice(0, 4).map((g) => g[1]).join(', ')})`);
      check(!/पिछली ख़रीदारी/.test(body) && !(await page.getByLabel('सुनें').count()), 'no extra line, no speaker (C184)');
      await shot(page, dir, 'shelf-home');
      await page.getByText('सब देखें', { exact: true }).first().click();
      await page.waitForTimeout(2000);
      check((await page.getByText('खरीदें', { exact: true }).filter({ visible: true }).count()) >= 4, '"सब देखें" opens all of them on one page');
      await shot(page, dir, 'shelf-all');
    } else {
      const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
      if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
      await tab(/Menu|मेनू/).click();
      await page.waitForTimeout(1500);
      await page.getByText('For you row', { exact: true }).first().click();
      await page.waitForTimeout(2500);
      await page.getByText('+ Add a season', { exact: true }).click();
      await page.getByLabel('Name Hindi').fill('हार्नेस मेला');
      await page.getByLabel('Name English').fill('Harness');
      const day = (n) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
      await page.getByLabel('First day').fill('20-3-27');
      await page.getByLabel('Last day').fill(day(3));
      await page.getByLabel('Find a product').fill(goods[5][1]);
      await page.getByText('Search', { exact: true }).last().click();
      await page.getByText(`+ ${goods[5][1]}`, { exact: true }).first().click({ timeout: 8000 });
      await page.getByText('Save', { exact: true }).last().click();
      check(await page.getByText(/Write both days as YYYY-MM-DD/).first().waitFor({ timeout: 4000 }).then(() => true, () => false), 'a wrong date is explained');
      await page.getByLabel('First day').fill(day(0));
      await page.getByText('Save', { exact: true }).last().click();
      check(await page.getByText('Running now', { exact: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false), 'season saved and running');
      await page.getByText('Work it out now', { exact: true }).click();
      check(await page.getByText('Done', { exact: true }).first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'worked out');
      check(Number(sql(`SELECT COUNT(*) FROM user_shelf WHERE user_id=${cid} AND product_id=${goods[5][0]} AND reason='SEASON'`)) === 1, 'the season’s item is in the customer’s row');
      await shot(page, dir, 'shelf-admin');
    }
    check(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    clean();
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
