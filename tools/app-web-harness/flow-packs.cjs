// App flow, two people. Owner: Menu → Sellers / shops → find a product → its rules + packs (add a pack,
// turn it off) → Menu → Enquiries. Customer (FB_CUSTOMER_PHONE, separate run with FB_ROLE=customer):
// Search → product → pack chips → buy a pack; and "पूछताछ करें" form. v2 P3b (A36, MASTER §6).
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
    await page.locator('input[placeholder="aloo, आटा…"]').fill(process.env.FB_PRODUCT_Q || 'आलू');
    await page.getByText('Search', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    await page.locator('[role="button"]').filter({ hasText: process.env.FB_PRODUCT_Q || 'आलू' }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    check(/Rules for this product/.test(body) && /Packs \/ sizes/.test(body), 'rules + packs cards for the product');
    await page.getByText('Save rules', { exact: true }).click();
    await page.waitForTimeout(2000);
    check(/Saved/.test(await texts()), 'rules saved');
    // C307 — a second pack of the base pack's size needs its own name; the base pack is changed in the same place
    const stamp = String(Date.now() % 1e5);
    await page.getByText('Add a pack', { exact: true }).click();
    const box = (n) => page.locator(`[aria-label="${n}"]`);
    await box('Pack quantity').fill('1');
    await box('Pack price').fill('49');
    await box('Pack stock').fill('5');
    await page.getByText('Save pack', { exact: true }).click();
    await page.waitForTimeout(1500);
    check(/already a pack of this size/.test(await texts()), 'same size without a name: says what to do');
    await shot(page, dir, 'packs-name');
    await box('Pack name in Hindi').fill(`बड़ा ${stamp}`);
    await box('Pack name in English').fill(`Big ${stamp}`);
    await page.getByText('Save pack', { exact: true }).click();
    await page.waitForTimeout(2500);
    check((await texts()).includes(`Big ${stamp} · 1 `), 'listed by its name and size');
    body = await texts();
    check(/Pack added/.test(body) && /₹49\.00 · stock 5/.test(body), 'pack added and listed');
    await shot(page, dir, 'packs');
    await page.getByText('Edit this pack', { exact: true }).first().click();
    const before = await box('Pack stock').inputValue();
    await box('Pack stock').fill(String(Number(before) + 3));
    await page.getByText('Save pack', { exact: true }).click();
    await page.waitForTimeout(2500);
    check(new RegExp(`base pack ₹[\\d.]+ · stock ${Number(before) + 3}`).test(await texts()), 'base pack changed on its own');
    await page.getByText('Turn off', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    check(/· off/.test(await texts()), 'pack turned off');
    let ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
    await page.locator('[aria-label="Back"], [aria-label="पीछे"]').first().click().catch(() => page.goBack());
    await page.waitForTimeout(1500);
    await page.getByText(/^Enquiries$/).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/Customers' questions|Customers’ questions|questions on products/.test(body) && (/New|In progress|Done/.test(body) || /No enquiries/.test(body)), 'enquiries screen');
    await shot(page, dir, 'enquiries');
    ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  // the browser itself reports the refused save (422) as an error line
  const odd = errors.filter((e) => !/status of 422/.test(e));
  check(odd.length === 0, `no page errors (${odd.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
