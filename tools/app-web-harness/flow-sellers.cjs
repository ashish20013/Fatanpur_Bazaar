// App flow (owner): Menu → Sellers / shops → add a shop → find a product → add that shop's offer →
// approve it → the product's sellers list shows it live. v2 P3a (A33–A35). Needs FB_PRODUCT_Q (a product name).
const { readFileSync } = require('node:fs');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const step = (m) => console.log('→', m);
const otpFor = (p) => {
  if (process.env.FB_TEST_OTP) return process.env.FB_TEST_OTP;
  const lines = readFileSync(process.env.FB_OTP_LOG, 'utf8').trim().split('\n').reverse();
  const hit = lines.map((l) => l.split(' ')).find((x) => (x[1] || '').endsWith(p));
  if (!hit) throw new Error('no OTP in log');
  return hit[2];
};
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
    await page.locator('input:visible').first().fill(otpFor(phone));
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    step('after login: ' + (await texts()).slice(0, 160));
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    step('staff home: ' + (await texts()).slice(0, 200));
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    step('menu: ' + (await texts()).slice(0, 900));
    await page.getByText(/^Sellers \/ shops$/).first().click();
    await page.waitForTimeout(3000);
    let body = await texts();
    check(/Fatanpur Bazaar is the default seller/.test(body) && /Default/.test(body), 'sellers screen with the default seller');
    const shop = `Harness Kirana ${Date.now() % 100000}`;
    await page.getByText('Add a shop', { exact: true }).first().click();
    await page.waitForTimeout(600);
    const inputs = page.locator('input:visible');
    await inputs.nth(0).fill(shop);
    await inputs.nth(1).fill('हार्नेस किराना');
    await page.getByText('Save', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/Shop added/.test(body) && body.includes('हार्नेस किराना'), 'shop added and listed');
    await shot(page, dir, 'sellers');
    await page.locator('input[placeholder="aloo, आटा…"]').fill(process.env.FB_PRODUCT_Q || 'आलू');
    await page.getByText('Search', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    const hit = page.locator('[role="button"]').filter({ hasText: process.env.FB_PRODUCT_Q || 'आलू' }).first();
    await hit.click();
    await page.waitForTimeout(2000);
    body = await texts();
    check(/Best seller: (automatic|pinned)/.test(body) && /\(default\)/.test(body), 'product sellers panel opened');
    await page.getByRole('radio', { name: 'हार्नेस किराना' }).last().click();
    const pin = page.locator('input:visible:not([type=checkbox])');
    const n = await pin.count();
    await pin.nth(n - 2).fill('1.00');
    await pin.nth(n - 1).fill('7');
    await page.getByText('Save (goes for review)', { exact: true }).click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/Offer added/.test(body) && /PENDING/.test(body), 'offer added, waiting for review');
    await page.getByText('Approve', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/Approved/.test(body) && /APPROVED/.test(body), 'offer approved');
    await shot(page, dir, 'sellers_product');
    // tidy up: remove the offer (reason asked inline — Android has no text prompt)
    await page.getByText('Remove', { exact: true }).last().click();
    await page.waitForTimeout(600);
    await page.locator('input:visible').first().fill('harness cleanup');
    await page.getByText('Confirm', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    check(/REMOVED/.test(await texts()), 'removed with a reason');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
