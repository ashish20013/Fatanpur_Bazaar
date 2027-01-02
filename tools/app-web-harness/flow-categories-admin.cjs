// App flow (admin, v2 P12c): Menu → Categories → the list category: registration "Nobody" → DB; its seo text stays; back to Shop. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  sql("UPDATE categories SET seo_title='जाँच' WHERE slug='list'");
  const { browser, page, errors } = await openApp();
  const vis = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
  const tab = (n) => page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n })).first();
  try {
    await page.waitForTimeout(2000);
    await tab(/प्रोफ़ाइल/).click(); await page.waitForTimeout(1200);
    await vis('लॉगिन करें').first().click(); await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(process.env.FB_PHONE);
    await page.getByText(/OTP भेजें/).first().click(); await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(process.env.FB_TEST_OTP);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click(); await page.waitForTimeout(4000);
    for (const t of ['बाद में', 'स्टाफ़ के रूप में लॉगिन करें']) if (await vis(t).count()) { await vis(t).first().click(); await page.waitForTimeout(2500); }
    if (await tab(/Menu|मेनू/).count()) { await tab(/Menu|मेनू/).click(); await page.waitForTimeout(1500); }
    await vis('Categories').first().click(); await page.waitForTimeout(3000);
    const card = page.getByText('लिस्ट ऑर्डर', { exact: true }).last().locator('xpath=ancestor::div[.//*[text()="Registration on this page"]][1]');
    check(await card.getByText('Feature page', { exact: true }).count() === 1, 'marked as a feature page');
    await card.getByText('Nobody', { exact: true }).click(); await page.waitForTimeout(2000);
    check(sql("SELECT CONCAT(join_role,':',seo_title,':',is_active) FROM categories WHERE slug='list'") === 'NONE:जाँच:1', 'saved; the other texts stay');
    await shot(page, dir, 'categories-admin');
    await card.getByText('Shop', { exact: true }).click(); await page.waitForTimeout(2000);
    check(sql("SELECT join_role FROM categories WHERE slug='list'") === 'SELLER', 'back to shop');
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); await shot(page, dir, 'categories-admin-error'); }
  sql("UPDATE categories SET seo_title=NULL, join_role='SELLER' WHERE slug='list'");
  console.log(errors.length ? `errors: ${errors.slice(0, 3)}` : 'no page errors', fail ? `— ${fail} failed` : 'PASS');
  await browser.close();
})();
