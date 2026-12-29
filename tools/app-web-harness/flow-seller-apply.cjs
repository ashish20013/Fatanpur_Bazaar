// App flow (customer → seller application, v2 P7c): the shop form asks KYC + bank + shop pin (map: "यही सही जगह है"),
// sends it; the DB holds the pin exact, the bank sealed (no account digits), Aadhaar last 4 only. Sandbox only:
// the application is withdrawn at the end.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  sql(`UPDATE partner_applications SET status='WITHDRAWN' WHERE user_id=${uid} AND status='PENDING'`);
  sql(`UPDATE settings SET value='1' WHERE \\\`key\\\`='feature_partner_apply_enabled'`);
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
    // after login the app may land on home — open Profile again
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1500);
    await page.getByText('दुकानदार / सेलर रजिस्ट्रेशन', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForTimeout(2500);
    await page.getByText('किराना', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForTimeout(2000);
    await page.waitForTimeout(500);
    let body = await texts();
    check(body.includes('दुकान की जानकारी') && body.includes('बैंक खाता'), 'shop form asks KYC + bank');
    const fillAfter = async (label, value) => {
      const lab = page.getByText(new RegExp('^' + label.replace(/[/()]/g, (c) => '\\' + c) + '\\s*\\*?$')).first();
      const input = lab.locator('xpath=following::input[1] | following::textarea[1]').first();
      await input.fill(value);
    };
    // try sending without the pin → told to choose it
    const inputs = page.locator('input:visible');
    await inputs.nth(0).fill('Harness Gupta');
    await fillAfter('दुकान का नाम', 'हार्नेस किराना');
    await fillAfter('गाँव / क्षेत्र', 'Raniganj');
    await fillAfter('दुकान का पता', 'Station road, Raniganj');
    await fillAfter('खाताधारक का नाम', 'Harness Gupta');
    await fillAfter('खाता नंबर', '001122334455');
    await fillAfter('IFSC कोड', 'sbin0001234');
    await fillAfter('आधार के आखिरी 4 अंक', '4321');
    await page.getByText('आवेदन भेजें', { exact: true }).last().click();
    await page.waitForTimeout(1200);
    body = await texts();
    if (!body.includes('दुकान की जगह चुनें — राइडर')) console.log('BODY', body.slice(0, 900));
    check(body.includes('दुकान की जगह चुनें — राइडर'), 'no pin → told to choose it');
    await page.getByText('दुकान की जगह चुनें', { exact: true }).last().click();
    await page.waitForTimeout(4000);
    await shot(page, dir, 'seller-apply-1-map');
    await page.getByText('यही सही जगह है', { exact: true }).last().click();
    await page.waitForTimeout(800);
    body = await texts();
    check(/जगह चुनी गई \(/.test(body), 'pin chosen');
    await page.getByText('आवेदन भेजें', { exact: true }).last().click();
    await page.waitForTimeout(3000);
    await shot(page, dir, 'seller-apply-2-sent');
    const row = sql(`SELECT CONCAT_WS('|', requested_role, pin_lat IS NOT NULL, LEFT(bank_enc,5), bank_last4, bank_ifsc, aadhaar_last4, INSTR(bank_enc,'001122334455')) FROM partner_applications WHERE user_id=${uid} AND status='PENDING' ORDER BY id DESC LIMIT 1`);
    check(row.startsWith('SELLER|1|bank:|4455|SBIN0001234|4321|0'), 'DB: pin, bank sealed (no digits), IFSC upper, Aadhaar 4 → ' + row);
    // P7c-2 — KYC photo from the "phone" (mocked picker → a real JPEG)
    await page.waitForTimeout(1500);
    await page.getByText('GST प्रमाण-पत्र', { exact: true }).first().click();
    await page.getByText('फ़ोटो चुनें और भेजें', { exact: true }).first().click(); await page.waitForTimeout(500);
    check(/GST का पूरा नंबर लिखें/.test(await texts()), 'a paper needs its number');
    await page.getByLabel('काग़ज़ पर लिखा पूरा नंबर').fill('09ABCDE1234F1Z5');
    await page.getByText('फ़ोटो चुनें और भेजें', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    await shot(page, dir, 'seller-apply-3-docs');
    check(body.includes('दस्तावेज़ भेज दिया') && body.includes('जाँच बाकी'), 'KYC photo sent, status shown');
    const doc = sql(`SELECT CONCAT_WS('|', kind, file_mime, LEFT(file_path, 12)) FROM kyc_documents WHERE user_id=${uid} ORDER BY id DESC LIMIT 1`);
    check(doc === 'GST|image/jpeg|private/kyc/', 'DB: private, re-encoded JPEG → ' + doc);
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(w <= 0, 'no horizontal scroll');
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    sql(`UPDATE partner_applications SET status='WITHDRAWN' WHERE user_id=${uid} AND status='PENDING'`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
