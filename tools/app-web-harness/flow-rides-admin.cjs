// App flow (admin, v2 P10b): a paid ride nobody took (sandbox row, escalated) → Menu → "Rides" → shown as escalated →
// cancel with a reason → DB CANCELLED + full refund to the wallet. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const rider = process.env.FB_RIDER_PHONE;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q.replace(/`/g, "\\`")}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const rid = sql(`SELECT id FROM users WHERE phone LIKE '%${rider}'`);
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${process.env.FB_CUSTOMER_PHONE}'`);
  const no = `RD-19990101-${String(Math.floor(Math.random() * 8000) + 1000)}`;
  try {
    sql(`UPDATE settings SET value='1' WHERE \`key\`='feature_rides_enabled'`);
    sql(`UPDATE wallets SET balance=500 WHERE user_id=${cid}`);
    sql(`INSERT INTO rides (ride_number, customer_id, vehicle_kind, pickup_lat, pickup_lng, pickup_label, drop_lat, drop_lng, drop_label, distance_m, straight_m, distance_kind, rate_per_km, min_fare, fare, rider_share, pay_method, amount_paid, status, ride_otp, paid_at, searching_since, escalated_at) VALUES ('${no}', ${cid}, 'BIKE', 25.7420000, 81.9540000, 'हार्नेस पिकअप', 25.7720000, 81.9540000, 'हार्नेस ड्रॉप', 4300, 3300, 'STRAIGHT', 8.00, 20.00, 35.00, 35.00, 'WALLET', 35.00, 'SEARCHING', '1234', NOW(), NOW() - INTERVAL 9 MINUTE, NOW())`);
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
    await page.getByText('Rides', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    check(await page.getByText(no).first().isVisible().catch(() => false), 'ride listed');
    check(await page.getByText('No rider — escalated').first().isVisible().catch(() => false), 'shown as escalated');
    const card = page.getByText(no).first().locator('xpath=ancestor::div[.//*[text()="Assign / cancel"]][1]');
    await card.getByText('Assign / cancel', { exact: true }).click();
    await page.waitForTimeout(1500);
    await page.getByLabel('Reason to cancel (customer sees it)').fill('हार्नेस: कोई राइडर नहीं');
    await page.getByText('Cancel + full refund', { exact: true }).click();
    await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM rides WHERE ride_number='${no}'`) === 'CANCELLED', 'cancelled in DB');
    check(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`) === '535.00', 'full refund to the wallet');
    await shot(page, dir, 'rides-admin');
    check(errors.length === 0, `no page errors (${errors.length})`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE settings SET value='0' WHERE \`key\`='feature_rides_enabled'`);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
