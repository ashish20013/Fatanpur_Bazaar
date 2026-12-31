// App flow (customer): login → Profile → new address → the spot is taken from the phone by itself → saved without a map;
// changing it by a Google Maps link; a village elsewhere; a weak reading (C188). v2 P14b.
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
    const vis = (re, ms = 9000) => page.getByText(re).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
    check(await vis(/अपने-आप ली गई/), 'the spot is there without a tap');
    let body = await texts();
    check(!/मोहल्ला|लैंडमार्क|पिन कोड|ज़िला/.test(body), 'no house, landmark, district or pin code');
    check(/फतनपुर/.test(body), 'village filled in from the phone');
    await shot(page, dir, 'addr_auto');
    await page.getByText(/जगह बदलें/).first().click();
    await page.waitForTimeout(1200);
    if (process.env.FB_GOOGLE) { // C253: a Google link is only offered while Google's map is on
    await page.getByText('Google Maps का लिंक है?', { exact: true }).click();
    const link = page.getByLabel(/Google Maps का लिंक चिपकाएँ/);
    await link.fill('https://mappls.com/abc');
    await page.getByText('लगाएँ', { exact: true }).click();
    check(await vis('सिर्फ़ Google Maps का लिंक चलेगा', 3000), 'another link refused');
    await link.fill('https://www.google.com/maps/place/X/@25.7,81.9,17z/data=!3d25.7431111!4d81.9552222');
    await page.getByText('लगाएँ', { exact: true }).click();
    await page.waitForTimeout(1500);
    } else check(!(await page.getByText(/Google Maps का लिंक/).filter({ visible: true }).count()), 'our own map: nothing of Google is offered');
    await shot(page, dir, 'addr_map');
    await page.getByText('यही सही जगह है', { exact: true }).first().click();
    if (process.env.FB_GOOGLE) check(await vis('जगह पक्की हो गई'), 'the linked spot is taken');
    const inputs = page.locator('input:visible');
    for (const [k, v] of [['सामान लेने वाले का नाम', 'राम'], ['पिता / पति / अभिभावक का नाम', 'जाँच ऐप'], ['मोबाइल', phone]]) await page.getByLabel(k, { exact: true }).filter({ visible: true }).fill(v);
    const ov1 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov1 <= 0, `no horizontal overflow (${ov1})`);
    await page.getByText('यह पता सहेजें', { exact: true }).last().click();
    if (!(await vis(/जाँच ऐप का घर/, 5000))) console.log('  said:', (await page.getByRole('alert').allInnerTexts()).join(' | '), (await inputs.evaluateAll((x) => x.map((i) => i.getAttribute('aria-label')))).join(' , '));
    check(await vis(/जाँच ऐप का घर/), 'saved; the guardian names the house');
    await shot(page, dir, 'addr_saved');
    // too weak a reading (>500 m) is never used
    await page.evaluate(() => { globalThis.__FB_GPS__ = { lat: 25.742, lng: 81.954, accuracy: 900 }; });
    await page.getByText(/नया पता/).first().click();
    check(await vis('मेरी लोकेशन लें') && !(await vis(/अपने-आप ली गई/, 1500)), '900 m: not used, a button instead');
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
