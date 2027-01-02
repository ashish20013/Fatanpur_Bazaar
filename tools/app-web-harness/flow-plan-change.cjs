// App flow (v2 P13, C180–C181): his own list at purchase → the plan runs → less, more from the wallet → stop → the rest in
// the wallet → ask for it in the bank → take the request back. Local API + fb_dev only (the payment is written in the database).
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  sql(`UPDATE subscriptions SET status='EXPIRED' WHERE user_id=${cid} AND status IN ('PENDING_PAYMENT','ACTIVE'); UPDATE wallet_withdrawals SET status='CANCELLED' WHERE user_id=${cid} AND status='REQUESTED'`);
  const { browser, page, errors } = await openApp();
  const loc = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true });
  const vis = (t, ms = 8000) => loc(t).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (t) => loc(t).last().click();
  const btn = (n) => page.getByRole('button', { name: n }).filter({ visible: true });
  const one = (q) => sql(q.replace('$S', `(SELECT MAX(id) FROM subscriptions WHERE user_id=${cid})`));
  try {
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByLabel(/^प्रोफ़ाइल/)).last().click();
    await tap('लॉगिन करें'); await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone); await tap(/OTP भेजें/); await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp); await tap(/लॉगिन करें|आगे बढ़ें|सत्यापित/); await page.waitForTimeout(4000);
    if (await loc('बाद में').count()) { await loc('बाद में').first().click(); await page.waitForTimeout(1500); }
    await loc('प्रोफ़ाइल').last().click(); await page.waitForTimeout(1500);
    await loc('रोज़ का प्लान').first().click(); await vis('सामान बदलें');
    await btn('सामान बदलें').first().click();
    await page.locator('input:visible').first().fill('aloo');
    await btn(/जोड़ें$/).first().waitFor(); await btn(/ जोड़ें$/).first().click();
    await btn(/बढ़ाएँ$/).first().click(); await page.waitForTimeout(300);
    await shot(page, dir, 'plan-own');
    const want = (await btn(/^प्लान लें/).first().innerText()).replace(/[^\d.]/g, '');
    await btn(/^प्लान लें/).first().click(); await page.waitForTimeout(3000);
    check(Number(one('SELECT amount_total FROM subscriptions WHERE id=$S')) === Number(want), `button price = server price (${want})`);
    one('UPDATE subscriptions SET status="ACTIVE", amount_paid=amount_total, next_date=CURDATE()+INTERVAL 1 DAY WHERE id=$S');
    sql(`INSERT INTO wallets (user_id,balance) VALUES (${cid},5000) ON DUPLICATE KEY UPDATE balance=5000`);
    await page.goBack(); await page.waitForTimeout(800);
    await page.goBack().catch(() => {}); await page.waitForTimeout(800);
    if (!(await loc('मेरे प्लान').count())) await loc('प्रोफ़ाइल').last().click();
    await loc('मेरे प्लान').first().click(); await page.waitForTimeout(1500);
    await loc(/SUB-/).first().click(); check(await vis(/प्लान में बचे/), 'running plan: what is left in it');
    const per = one('SELECT per_delivery_amount FROM subscriptions WHERE id=$S');
    await btn('सामान बदलें').click(); await btn(/घटाएँ$/).first().click(); check(await vis(/बचेंगे/), 'less: says what will come back');
    await btn('बदलाव सेव करें').click(); check(await vis('बदल गया — अगली डिलीवरी से नया सामान आएगा'), 'less: saved');
    check(Number(one('SELECT per_delivery_amount FROM subscriptions WHERE id=$S')) < Number(per), 'less: next delivery costs less');
    await btn('सामान बदलें').click(); for (let i = 0; i < 5; i++) await btn(/बढ़ाएँ$/).first().click();
    check(await vis(/और चाहिए/), 'more: says how much more'); await shot(page, dir, 'plan-more');
    await loc(/वॉलेट से दें/).click(); await btn('बदलाव सेव करें').click(); await vis('बदल गया — अगली डिलीवरी से नया सामान आएगा');
    check(Number(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`)) < 5000, 'more: the wallet paid');
    const w0 = Number(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`)); const left = Number(one('SELECT amount_paid-amount_used FROM subscriptions WHERE id=$S'));
    await btn('प्लान बंद करें').click(); // the bag bar must not cover the last button (it did until P13)
    await page.locator('input:visible, textarea:visible').last().fill('बाहर जा रहा हूँ'); await btn('हाँ, बंद करें').click(); await page.waitForTimeout(2000);
    check(Math.abs(Number(sql(`SELECT balance FROM wallets WHERE user_id=${cid}`)) - w0 - left) < 0.001, `stopped: ₹${left} in the wallet at once`);
    await page.goBack(); await page.waitForTimeout(700); await page.goBack(); await page.waitForTimeout(700);
    await loc(/वॉलेट/).first().click(); check(await vis('पैसा बैंक में मंगाएँ'), 'wallet: bank request');
    await btn('पैसा बैंक में मंगाएँ').click();
    const f = page.locator('input:visible'); await f.nth(0).fill('75'); await f.nth(1).fill('टेस्ट ग्राहक'); await f.nth(2).fill('000011112222'); await f.nth(3).fill('000011112223'); await f.nth(4).fill('sbin0000001');
    await btn('रिक्वेस्ट भेजें').click(); check(await vis('दोनों खाता नंबर अलग हैं'), 'two different numbers are caught');
    await f.nth(3).fill('000011112222'); await btn('रिक्वेस्ट भेजें').click(); check(await vis('भेजना बाकी'), 'request made'); await shot(page, dir, 'wallet-bank');
    if (!process.env.FB_KEEP) { await btn('रिक्वेस्ट वापस लें').click(); check(await vis('वापस ली — वॉलेट में वापस'), 'taken back'); }
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 4).join(' | ')); await shot(page, dir, 'plan-change-error'); }
  console.log(errors.length ? `errors: ${errors.slice(0, 3)}` : 'no page errors', fail ? `— ${fail} failed` : '— all good');
  await browser.close();
})();
