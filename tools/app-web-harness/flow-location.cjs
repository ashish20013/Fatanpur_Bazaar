// App flow (customer): login → Profile → new address → "मेरी अभी की लोकेशन लें" → map opens ON the GPS reading
// (A52 / §11.3: GPS is only a suggestion) → "यही सही जगह है" → "जगह पक्की हो गई (GPS से)". v2 P2.5b.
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
    const asCustomer = page.getByText(/ग्राहक के रूप में/);
    if (await asCustomer.count()) { await asCustomer.first().click(); await page.waitForTimeout(2500); }
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(2000);
    await page.getByText(/नया पता/).first().click();
    await page.waitForTimeout(2000);
    await page.getByText('मेरी अभी की लोकेशन लें', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    check(/फ़ोन की GPS से \(±30 मीटर\)/.test(body), 'map opens on the GPS reading with its accuracy');
    check(body.includes('यही सही जगह है'), 'confirm button shown');
    await shot(page, dir, 'pin_map');
    const ov1 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov1 <= 0, `map: no horizontal overflow (${ov1})`);
    await page.getByText('यही सही जगह है', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    body = await texts();
    check(body.includes('जगह पक्की हो गई (GPS से)'), 'pin confirmed from GPS (unmoved)');
    await shot(page, dir, 'pin_confirmed');
    // too weak a reading (>500 m) is never used — the map opens on the village instead
    await page.evaluate(() => { globalThis.__FB_GPS__ = { lat: 25.742, lng: 81.954, accuracy: 900 }; });
    await page.getByText('मेरी अभी की लोकेशन लें', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes('नक्शे पर अपने गाँव से'), '>500 m: map opens without a GPS suggestion');
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
