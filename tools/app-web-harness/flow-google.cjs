// App flow (customer, C249): a build with a Google Maps key. The pin he confirms is what stands in the middle of Google's map, to the
// last digit the database keeps, whether he left it alone, dragged, double tapped or asked for his own place; and if Google stays
// silent, or the free share is nearly used, the app draws its own map. Run with FB_GOOGLE=1, the three keys filled in (any text)
// and the counter (infra/shared/georoute/switch.mjs) on port 8010. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_CUSTOMER_PHONE: cus, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}' LIMIT 1`);
  sql(`DELETE FROM otp_requests; DELETE FROM rate_limits; DELETE FROM addresses WHERE user_id=${cid} AND line1 LIKE 'गूगल%'`);
  const { browser, page, errors } = await openApp();
  const vis = (re, ms = 9000) => page.getByText(re).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).last().click();
  const map = page.getByTestId('google-map').filter({ visible: true }).last();
  const at = async () => (await map.getAttribute('data-at')).split(',').map(Number);
  const profile = () => page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByLabel(/^प्रोफ़ाइल/)).filter({ visible: true }).last().click();
  // one address, its pin put with `act` on the map; the saved row is compared with `want` (default: the middle of the map)
  const add = async (name, act, want) => {
    await tap(/नया पता/); await vis(/अपने-आप ली गई/); await tap(/जगह बदलें/); await map.waitFor(); await page.waitForTimeout(700);
    await act(); await page.waitForTimeout(500); const mid = await at(); if (name === 'गूगल खींचा') await shot(page, dir, 'google-pin');
    await tap('यही सही जगह है'); await vis('जगह पक्की हो गई');
    const inputs = page.locator('input:visible'); await inputs.nth(0).fill('राम'); await inputs.nth(1).fill(name); await inputs.nth(2).fill(cus);
    await tap('यह पता सहेजें'); await vis(new RegExp(name));
    const row = sql(`SELECT latitude, longitude FROM addresses WHERE user_id=${cid} ORDER BY id DESC LIMIT 1`).split('\t').map(Number); const w = want ?? mid;
    check(Math.abs(row[0] - w[0]) < 6e-8 && Math.abs(row[1] - w[1]) < 6e-8, `${name}: saved ${row} = ${w.map((x) => x.toFixed(7))}`);
    return mid;
  };
  try {
    await page.waitForTimeout(2000); await profile(); await tap('लॉगिन करें'); await page.waitForTimeout(1000); await page.locator('input:visible').first().fill(cus); await tap(/OTP भेजें/); await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp); await tap(/लॉगिन करें|आगे बढ़ें|सत्यापित/); await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true }); if (await later.count()) await later.first().click();
    const role = page.getByText(/ग्राहक के रूप में/); if (await role.count()) await role.first().click(); await page.waitForTimeout(1500); await profile(); await page.waitForTimeout(1500);
    const gps = { lat: 25.7433333, lng: 81.9566667, accuracy: 8 }; await page.evaluate((g) => { globalThis.__FB_GPS__ = g; }, gps); const here = [gps.lat, gps.lng];
    const drag = async () => { const b = await map.boundingBox(); await page.mouse.move(b.x + 200, b.y + 200); await page.mouse.down(); await page.mouse.move(b.x + 120, b.y + 260, { steps: 6 }); await page.mouse.up(); };
    await add('गूगल वहीं', async () => {}, here);
    const a = await add('गूगल खींचा', drag); check(Math.abs(a[0] - here[0]) > 1e-4, 'it really moved');
    const b = await add('गूगल दो टैप', async () => { const r = await map.boundingBox(); await page.mouse.dblclick(r.x + 60, r.y + 300); }); check(Math.abs(b[1] - here[1]) > 1e-4, 'a double tap moves the middle too');
    await add('गूगल मेरी जगह', async () => { await drag(); await tap(/मेरी जगह/); await page.waitForTimeout(3500); }, here);
    await add('गूगल बटन', async () => { const z = Number(await map.getAttribute('data-zoom')); await page.getByLabel(/बड़ा करें|पास/).last().click(); await page.waitForTimeout(300); check(Number(await map.getAttribute('data-zoom')) > z, 'the + button works'); }, here);
    // the free share is nearly used while his map is open: it changes under his eyes, the pin does not
    await tap(/नया पता/); await vis(/अपने-आप ली गई/); await tap(/जगह बदलें/); await map.waitFor(); check(await vis(/Google Maps का लिंक है/), 'a pasted Google link is taken while Google is on');
    await tap('सैटेलाइट'); check(await vis('सादा नक्शा'), 'satellite and back'); await shot(page, dir, 'google-satellite'); await tap('सादा नक्शा');
    await fetch('http://127.0.0.1:8010/v1/fail', { method: 'POST', body: JSON.stringify({ project: 'localhost', sku: 'routes', kind: 'DOWN' }) });
    check(await page.waitForFunction(() => !document.querySelector('[data-testid=google-map]'), null, { timeout: 55000 }).then(() => true, () => false), 'the server says OSM: the open map changes by itself'); check(await vis(/OpenStreetMap/), 'with its credit line'); check(!(await page.getByText(/Google Maps का लिंक है/).filter({ visible: true }).count()), 'and nothing of Google is offered'); await shot(page, dir, 'google-to-osm');
    await tap('यही सही जगह है'); await vis('जगह पक्की हो गई');
    await fetch('http://127.0.0.1:8010/v1/resume', { method: 'POST', body: JSON.stringify({ project: 'localhost' }) });
    check(await page.waitForFunction(() => document.querySelector('[data-testid=google-map]'), null, { timeout: 55000 }).then(() => true, () => false), 'and back to Google when it is allowed again'); await tap('रद्द करें'); await page.waitForTimeout(800);
    // Google silent: the app's own map after a while, pin still right
    await page.evaluate(() => { window.__noGoogle = true; }); await tap(/नया पता/); await vis(/अपने-आप ली गई/); await tap(/जगह बदलें/); await map.waitFor();
    check(await page.waitForFunction(() => !document.querySelector('[data-testid=google-map]'), null, { timeout: 20000 }).then(() => true, () => false), 'no picture from Google: our own map comes'); check(await vis(/OpenStreetMap/), 'with its credit line'); await shot(page, dir, 'google-silent');
    check(errors.filter((e) => !/404|Failed to load/.test(e)).length === 0, `no errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) { fail++; console.log('ERROR', String(e).slice(0, 400)); await shot(page, dir, 'google-error'); }
  sql(`DELETE FROM addresses WHERE user_id=${cid} AND line1 LIKE 'गूगल%'`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
