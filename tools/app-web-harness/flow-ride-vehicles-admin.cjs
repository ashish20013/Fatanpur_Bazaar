// App flow (admin, v2 P10a): a rider's bike with one paper (sandbox rows) → Menu → "Ride vehicles" → accept the paper,
// approve the bike → DB says ACCEPTED / APPROVED; the owner sees the legal-check form. Sandbox only, cleaned up after.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const rider = process.env.FB_RIDER_PHONE;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const rid = sql(`SELECT id FROM users WHERE phone LIKE '%${rider}'`);
  try {
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE reg_no='UP72AD9090'`);
    sql(`INSERT INTO ride_vehicles (rider_id, kind, reg_no, model, seats) VALUES (${rid}, 'BIKE', 'UP72AD9090', 'Harness bike', 1)`);
    const vid = sql(`SELECT id FROM ride_vehicles WHERE reg_no='UP72AD9090'`);
    sql(`INSERT INTO ride_vehicle_docs (vehicle_id, rider_id, kind, file_path, file_mime, file_size) VALUES (${vid}, ${rid}, 'RC', 'private/ride-docs/none.jpg', 'image/jpeg', 10)`);
    const { browser, page, errors } = await openApp();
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
    await page.getByText('Ride vehicles', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    check(await page.getByText(/UP72AD9090/).first().isVisible().catch(() => false), 'pending bike listed');
    check(await page.getByText('Missing / out of date: RC, INSURANCE, LICENCE').first().isVisible().catch(() => false), 'shows missing papers');
    check(await page.getByText('Save legal check', { exact: true }).count() > 0, 'owner sees the legal-check form');
    await page.getByText('Accept', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM ride_vehicle_docs WHERE vehicle_id=${vid}`) === 'ACCEPTED', 'paper accepted in DB');
    await page.getByText('Approve vehicle', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM ride_vehicles WHERE id=${vid}`) === 'APPROVED', 'bike approved in DB');
    await shot(page, dir, 'ride-vehicles-admin');
    check(errors.length === 0, `no page errors (${errors.length})`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE reg_no='UP72AD9090'`);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
