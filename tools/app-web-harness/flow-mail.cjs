// C305 — login by email in the app: typo put right, code from the letter, nothing else asked at login,
// the number added in the profile and with it the old account back;
// C315: an address only typed in an old profile asks for that account's number once. Needs a mail server that writes "<to>\t<subject>" lines to FB_MAILBOX (sandbox only).
const { execSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_CUSTOMER_PHONE || process.env.FB_PHONE;
const mailbox = process.env.FB_MAILBOX || '';
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();
const fresh = () => sql('DELETE FROM otp_requests; DELETE FROM mail_otps; DELETE FROM rate_limits;');
const code = (to) => readFileSync(mailbox, 'utf8').trim().split('\n').filter((l) => l.startsWith(`${to}\t`)).pop().split('\t')[1].slice(0, 6);

(async () => {
  if (!existsSync(mailbox)) { console.log('SKIP: no FB_MAILBOX'); process.exit(0); }
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  sql(`UPDATE users SET login_email=NULL, email=NULL WHERE phone='91${phone}'; UPDATE settings SET value='1' WHERE \`key\`='feature_mail_login_enabled';`);
  fresh();
  await new Promise((r) => setTimeout(r, 31000)); // the API keeps settings for half a minute
  const { browser, page, errors } = await openApp();
  const vis = (l) => l.filter({ visible: true });
  const tap = async (name) => { await vis(page.getByText(name, { exact: true })).last().click(); await page.waitForTimeout(700); };
  const profile = async () => { await vis(page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ }))).last().click(); await page.waitForTimeout(1500); };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  try {
    await page.waitForTimeout(1500);
    await profile(); await tap('लॉगिन करें');
    await tap('ईमेल से लॉगिन करें');
    await vis(page.getByPlaceholder('naam@gmail.com')).fill(`shyam${Date.now() % 1e6}@gmial.com`);
    await vis(page.getByText(/^क्या यह /)).click();
    const mail = await vis(page.getByPlaceholder('naam@gmail.com')).inputValue();
    check(/@gmail\.com$/.test(mail), 'a mistyped gmail is put right in one tap');
    check(await fits(), '360 fits'); await shot(page, dir, 'mail-1');
    await tap('कोड भेजें'); await page.waitForTimeout(1500);
    const box = vis(page.getByPlaceholder('000000')).last();
    await page.evaluate((t) => { globalThis.__FB_COPIED__ = { at: Date.now(), text: t }; for (const v of ['hidden', 'visible']) { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); } }, code(mail));
    await page.waitForTimeout(1000);
    check((await box.inputValue()) === code(mail), 'the code copied in the mail app is there on coming back');
    await shot(page, dir, 'mail-2');
    await tap('लॉगिन करें'); await page.waitForTimeout(2500);
    check((await page.getByText(/जोड़ें\?/).count()) === 0, 'nothing else is asked at login');
    await page.evaluate(() => { globalThis.__FB_COPIED__ = null; });
    if (await vis(page.getByText('बाद में', { exact: true })).count()) await tap('बाद में');
    await profile();
    await vis(page.getByText('लॉगिन किससे')).scrollIntoViewIfNeeded(); await shot(page, dir, 'mail-3');
    fresh();
    await vis(page.getByText('जोड़ें', { exact: true })).first().click(); await page.waitForTimeout(500);
    await vis(page.getByLabel('मोबाइल नंबर')).fill(phone); await tap('कोड भेजें'); await page.waitForTimeout(1500);
    await vis(page.getByLabel('6 अंकों का कोड')).fill(process.env.FB_TEST_OTP); await tap('सहेजें'); await page.waitForTimeout(3000);
    check(sql(`SELECT login_email FROM users WHERE phone='91${phone}'`) === mail.replace(/\./g, '').replace('gmailcom', 'gmail.com'), 'the email moved to his old account');
    await profile();
    await vis(page.getByText('लॉगिन किससे')).scrollIntoViewIfNeeded(); await shot(page, dir, 'mail-4');
    check((await page.getByText(`+91 ${phone}`).count()) > 0 && (await page.getByText(mail).count()) > 0, 'the profile shows both');
    check(await fits(), 'profile: 360 fits');
    // ── the address stands in an account that never proved it ──
    const typed = `likhi${Date.now() % 1e6}@example.com`;
    const id = sql(`SELECT id FROM users WHERE phone='91${phone}'`);
    sql(`UPDATE users SET email='${typed}', login_email=NULL WHERE id=${id}`);
    fresh();
    await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
    await profile(); await tap('लॉगिन करें'); await tap('ईमेल से लॉगिन करें');
    await vis(page.getByPlaceholder('naam@gmail.com')).fill(typed); await tap('कोड भेजें'); await page.waitForTimeout(1500);
    await vis(page.getByPlaceholder('000000')).last().fill(code(typed)); await tap('लॉगिन करें'); await page.waitForTimeout(2000);
    check((await page.getByText('यह आपका ही खाता है?').count()) > 0 && (await page.getByText(new RegExp(phone.slice(-4))).count()) > 0, 'asks for the code of that number');
    check(await fits(), 'confirm: 360 fits'); await shot(page, dir, 'mail-5');
    await vis(page.getByLabel('6 अंकों का कोड')).fill(process.env.FB_TEST_OTP); await tap('खाता खोलें'); await page.waitForTimeout(3000);
    check(sql(`SELECT login_email FROM users WHERE id=${id}`) === typed, 'the same account, and the email opens it from now on');
    check((await page.getByText(typed).count()) > 0, 'and he is back on his profile');
    check(!errors.filter((e) => !/Failed to load/.test(e)).length, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 400)); await shot(page, dir, 'mail-err'); fail++;
  }
  sql("UPDATE settings SET value='0' WHERE `key`='feature_mail_login_enabled'");
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
