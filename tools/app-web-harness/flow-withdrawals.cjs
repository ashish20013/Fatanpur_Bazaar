// App flow (admin, v2 P13): a customer's wallet → bank request: see the account, record the UTR; a second one refused → money
// back in the wallet. Then Settings → "Test Cashfree". Local API + fb_dev only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_CUSTOMER_PHONE: cus, FB_TEST_OTP: otp, FB_API_LOCAL: api } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const bal = (id) => Number(sql(`SELECT balance FROM wallets WHERE user_id=${id}`));
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${cus}'`);
  sql(`UPDATE wallet_withdrawals SET status='CANCELLED' WHERE status='REQUESTED'; INSERT INTO wallets (user_id,balance) VALUES (${cid},500) ON DUPLICATE KEY UPDATE balance=500`);
  const post = (p, body, tok) => fetch(`${api}/v1${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('/auth/otp/send', { phone: cus, purpose: 'LOGIN' });
  const tok = (await post('/auth/otp/verify', { phone: cus, purpose: 'LOGIN', otp, platform: 'ANDROID' })).data?.accessToken;
  const ask = async () => (await post('/users/me/wallet/withdrawals', { amount: '100', dest: { method: 'BANK', holder: 'टेस्ट ग्राहक', account: '000011112222', ifsc: 'SBIN0000001' } }, tok)).data?.number;
  const { browser, page, errors } = await openApp();
  const loc = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true });
  const vis = (t, ms = 8000) => loc(t).first().waitFor({ timeout: ms }).then(() => true, () => false);
  try {
    const no = await ask(); check(/^WD-/.test(no ?? ''), `customer asked: ${no}`);
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByLabel(/^प्रोफ़ाइल/)).last().click();
    await loc('लॉगिन करें').last().click(); await page.waitForTimeout(1200);
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    await page.locator('input:visible').first().fill(phone); await loc(/OTP भेजें/).last().click(); await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp); await loc(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click(); await page.waitForTimeout(4000);
    if (await loc('स्टाफ़ के रूप में लॉगिन करें').count()) { await loc('स्टाफ़ के रूप में लॉगिन करें').first().click(); await page.waitForTimeout(3000); }
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    const go = async (t) => { await menu.click(); await page.waitForTimeout(1200); await loc(t).first().click(); await page.waitForTimeout(2000); };
    await go('Wallet to bank'); check(await vis(no), 'request listed');
    await loc(/show full account/).first().click(); check(await vis(/A\/c 000011112222/), 'full account on request');
    await shot(page, dir, 'withdrawals');
    await page.getByLabel('UTR or reason').first().fill('UTRAPP1234'); await loc('Sent — record it (भेज दिया)').first().click(); await page.waitForTimeout(1500);
    check(sql(`SELECT CONCAT(status,reference) FROM wallet_withdrawals WHERE request_number='${no}'`) === 'PAIDUTRAPP1234' && bal(cid) === 400, 'sent: recorded, ₹100 gone from the wallet');
    const no2 = await ask(); check(bal(cid) === 300, 'second request holds ₹100');
    await page.goBack(); await page.waitForTimeout(800); await go('Wallet to bank'); await vis(no2);
    await page.getByLabel('UTR or reason').first().fill('गलत IFSC'); await loc('Cannot send — back to wallet').first().click(); await page.waitForTimeout(1500);
    check(sql(`SELECT status FROM wallet_withdrawals WHERE request_number='${no2}'`) === 'REJECTED' && bal(cid) === 400, 'refused: the money is back in the wallet');
    await page.goBack(); await page.waitForTimeout(800); await go('Settings'); await loc('Test Cashfree').first().click();
    check(await vis(/Webhook link for Cashfree: .*\/v1\/webhooks\/payment\/cashfree/, 20000), 'Cashfree test: says what is missing, shows the webhook link');
    await shot(page, dir, 'cashfree-test');
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 4).join(' | ')); await shot(page, dir, 'withdrawals-error'); }
  console.log(errors.length ? `errors: ${errors.slice(0, 3)}` : 'no page errors', fail ? `— ${fail} failed` : '— all good');
  await browser.close();
})();
