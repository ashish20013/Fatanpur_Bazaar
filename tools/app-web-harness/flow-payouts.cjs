// App flow (admin, v2 P7b): partner payouts — a shop owed ₹90 (ledger row) shows red after 48 h → "I have paid this" →
// UTR → recorded → gone from "To pay", shows under "Paid". Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const name = 'पेआउट दुकान ' + Date.now().toString().slice(-5);
  sql(`INSERT INTO sellers (user_id,name,slug,is_default,commission_pct,cod_enabled,rating_avg,status) VALUES (NULL,'${name}','payout-shop-${Date.now()}',0,10,1,0,'ACTIVE')`);
  const sid = sql('SELECT MAX(id) FROM sellers');
  sql(`INSERT INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net, earned_at) VALUES (${sid}, NULL, 'ADJUST', 100.00, 10.00, 10.00, 90.00, NOW() - INTERVAL 50 HOUR)`);
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    await page.waitForTimeout(2500);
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
    await page.getByText('Partner payouts', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    let body = await texts();
    await shot(page, dir, 'payouts-1-due');
    check(body.includes(name) && body.includes('₹90.00'), 'shop owed ₹90.00 listed');
    check(/\b5\d h\b/.test(body), 'age in hours shown');
    const card = page.getByText(name, { exact: true }).locator('xpath=ancestor::div[.//*[text()="I have paid this"]][1]');
    await card.getByText('I have paid this', { exact: true }).first().click();
    await page.waitForTimeout(800);
    await page.getByLabel('UTR').fill('UTR' + Date.now().toString().slice(-8));
    await page.getByText('Paid — record it (भेज दिया)', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    await shot(page, dir, 'payouts-2-paid');
    check(/Recorded/.test(body), 'recorded message');
    check(sql(`SELECT COUNT(*) FROM seller_ledger WHERE seller_id=${sid} AND payout_id IS NULL`) === '0', 'ledger row paid in DB');
    check(sql(`SELECT COUNT(*) FROM payouts WHERE party='SELLER' AND party_id=${sid}`) === '1', 'payout row in DB');
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(w <= 0, 'no horizontal scroll');
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    sql(`UPDATE sellers SET status='ARCHIVED' WHERE id=${sid}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
