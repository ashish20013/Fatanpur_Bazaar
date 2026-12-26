// App flow (v2 P9b): a shop lists its own goods — "मेरा सामान" → search → pick → price/stock → sent for approval
// (DB: PENDING, shop from the login) → "नया सामान जोड़ने का अनुरोध" (DB row). Sandbox only; the test customer is a
// shop owner for the run and goes back to CUSTOMER afterwards.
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
  let sellerId = '';
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    sql(`UPDATE users SET role='SELLER' WHERE id=${uid}`);
    sql(`INSERT INTO sellers (user_id,name,slug,is_default,commission_pct,cod_enabled,rating_avg) VALUES (${uid},'हार्नेस बिल्डिंग','harness-bm-${Date.now()}',0,5,1,0)`);
    sellerId = sql('SELECT MAX(id) FROM sellers');
    const prod = sql(`SELECT CONCAT(id,'|',COALESCE(name_hi,name)) FROM products WHERE item_type='PRODUCT' AND is_available=1 AND id NOT IN (SELECT product_id FROM product_variants WHERE is_active=1) ORDER BY sold_count DESC LIMIT 1`).split('|');
    const pid = prod[0]; const pname = prod[1];
    const term = pname.split(' ')[0];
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
    await page.getByText('दुकान पैनल — नए ऑर्डर, पैकिंग', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    await page.getByRole('tab', { name: 'मेरा सामान' }).first().click();
    await page.waitForTimeout(2000);
    let body = await texts();
    check(body.includes('सामान लिस्ट करें') && body.includes('नया सामान जोड़ने का अनुरोध'), 'items tab');
    await page.getByLabel(/सामान खोजें/).fill(term);
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes(pname), 'search finds ' + pname);
    const row = page.getByText(pname, { exact: true }).first().locator('xpath=ancestor::div[.//*[text()="चुनें"]][1]');
    await row.getByText('चुनें', { exact: true }).first().click();
    await page.waitForTimeout(800);
    await page.getByLabel('आपका दाम (₹)').first().fill('49.50');
    await page.getByLabel('स्टॉक (कितने)').first().fill('12');
    await page.getByText('मंज़ूरी के लिए भेजें', { exact: true }).click();
    await page.waitForTimeout(2500);
    body = await texts();
    await shot(page, dir, 'seller-items-1');
    check(body.includes('भेज दिया'), 'sent message');
    check(sql(`SELECT CONCAT(status,'|',price,'|',stock_qty) FROM seller_offers WHERE seller_id=${sellerId} AND product_id=${pid}`) === 'PENDING|49.50|12', 'offer PENDING in DB, own shop');
    check(body.includes('मंज़ूरी बाक़ी'), 'listed with status');
    await page.getByLabel(/सामान का नाम/).fill('सीमेंट 43 ग्रेड हार्नेस');
    await page.getByLabel(/पैक \/ इकाई/).fill('50 किलो बोरी');
    const prices = page.getByLabel('आपका दाम (₹)');
    await prices.last().fill('410');
    await page.getByLabel('स्टॉक (कितने)').last().fill('40');
    await page.getByText('अनुरोध भेजें', { exact: true }).click();
    await page.waitForTimeout(2500);
    body = await texts();
    await shot(page, dir, 'seller-items-2');
    check(sql(`SELECT COUNT(*) FROM product_requests WHERE seller_id=${sellerId} AND name='सीमेंट 43 ग्रेड हार्नेस'`) === '1', 'request saved');
    check(body.includes('देखा जा रहा है'), 'request listed');
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(w <= 0, 'no horizontal scroll');
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message);
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id=${uid}`);
    if (sellerId) sql(`UPDATE sellers SET user_id=NULL, status='ARCHIVED' WHERE id=${sellerId}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
