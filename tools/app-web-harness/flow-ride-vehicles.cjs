// App flow (rider, v2 P10a): rides on (sandbox DB) → rider dashboard → "मेरी सवारी गाड़ी" → add a bike → upload the RC
// (harness picker = a real JPEG) and the insurance (expiry typed day/month/year) → both "जाँच बाकी", papers still missing.
// Sandbox only; everything goes back (vehicle removed, switch off) at the end.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q.replace(/`/g, '\\`')}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  try {
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE rider_id=${uid} OR reg_no='UP72HA4455'`);
    sql(`INSERT INTO ride_legal_checks (checked_on, valid_until, summary, created_by) VALUES (CURDATE(), CURDATE() + INTERVAL 90 DAY, 'harness record (sandbox only)', 1)`);
    sql(`UPDATE settings SET value='1' WHERE \`key\`='feature_rides_enabled'`);
    await new Promise((r) => setTimeout(r, 61000)); // the API keeps settings for 60 s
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
    const btn = page.getByText('मेरी सवारी गाड़ी', { exact: true }).first();
    check(await btn.waitFor({ timeout: 15000 }).then(() => true, () => false), 'dashboard shows "मेरी सवारी गाड़ी"');
    await btn.click();
    await page.waitForTimeout(2500);
    await page.getByLabel('गाड़ी नंबर').fill('up72 ha 4455');
    await page.getByLabel('गाड़ी का नाम / मॉडल').fill('Bajaj Platina');
    await page.getByText('सेव करें', { exact: true }).click();
    check(await page.getByText(/UP72HA4455/).first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'bike added (number cleaned)');
    // RC: no expiry
    await page.getByRole('radio', { name: 'RC (गाड़ी का रजिस्ट्रेशन)' }).click().catch(() => page.getByText('RC (गाड़ी का रजिस्ट्रेशन)').last().click());
    await page.getByLabel('काग़ज़ का पूरा नंबर').fill('UP72 HA 0000');
    await page.getByText('फ़ोटो या PDF चुनें', { exact: true }).click();
    check(await page.getByText(/RC पर वही गाड़ी नंबर/).waitFor({ timeout: 5000 }).then(() => true, () => false), 'RC of another vehicle refused');
    await page.getByLabel('काग़ज़ का पूरा नंबर').fill('UP72 HA 4455');
    await page.getByText('फ़ोटो या PDF चुनें', { exact: true }).click();
    check(await page.getByText('भेज दिया — जाँच के बाद बताएँगे।').waitFor({ timeout: 10000 }).then(() => true, () => false), 'RC sent');
    await page.waitForTimeout(1500);
    // insurance: needs an expiry, a past date is refused on the phone
    await page.getByText('बीमा', { exact: true }).last().click();
    await page.getByLabel('काग़ज़ का पूरा नंबर').fill('OG-24-1101-1802-00012345');
    const y = String(new Date().getFullYear() + 1);
    await page.getByLabel('दिन').fill('31');
    await page.getByLabel('महीना').fill('02');
    await page.getByLabel('साल').fill(y);
    await page.getByText('फ़ोटो या PDF चुनें', { exact: true }).click();
    check(await page.getByText('तारीख़ सही नहीं').waitFor({ timeout: 5000 }).then(() => true, () => false), '31 Feb refused');
    await page.getByLabel('दिन').fill('15');
    await page.getByText('फ़ोटो या PDF चुनें', { exact: true }).click();
    check(await page.getByText('भेज दिया — जाँच के बाद बताएँगे।').waitFor({ timeout: 10000 }).then(() => true, () => false), 'insurance sent');
    await page.waitForTimeout(1500);
    // Aadhaar: only the last 4, and it says how
    await page.getByText('आधार (नंबर छिपा हुआ)', { exact: true }).last().click();
    check(await page.getByText(/Masked Aadhaar/).isVisible(), 'Aadhaar: asks for the masked card');
    await page.getByLabel('आधार के आख़िरी 4 अंक').fill('123456784321');
    check((await page.getByLabel('आधार के आख़िरी 4 अंक').inputValue()).length === 4, 'the full number cannot be typed');
    check((await page.getByText('जाँच बाकी', { exact: true }).count()) >= 2, 'papers waiting for check');
    check(await page.getByText(/ये काग़ज़ चाहिए/).first().isVisible(), 'still shows what is missing');
    const db = sql(`SELECT COUNT(*) FROM ride_vehicle_docs d JOIN ride_vehicles v ON v.id=d.vehicle_id WHERE v.reg_no='UP72HA4455'`);
    check(db === '2', `two papers in the DB (${db})`);
    await shot(page, dir, 'ride-vehicles-rider');
    check(errors.length === 0, `no page errors (${errors.length})`);
    await browser.close();
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE reg_no='UP72HA4455'`);
    sql(`DELETE FROM ride_legal_checks WHERE summary='harness record (sandbox only)'`);
    sql(`UPDATE settings SET value='0' WHERE \`key\`='feature_rides_enabled'`);
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
