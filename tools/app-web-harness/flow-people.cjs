// App flow (admin, C267 + C268): second lock on → login asks for it → people list → block a customer (his open app is thrown out)
// → unblock → lock off. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const { totpAt, totpStep } = require('../../apps/api/dist/common/utils/totp.js');
const dir = process.argv[2];
const { FB_PHONE: admin, FB_CUSTOMER_PHONE: customer, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const clean = () => sql("DELETE FROM staff_mfa_backup_codes; DELETE FROM staff_mfa; UPDATE users SET status='ACTIVE' WHERE status='DISABLED'; DELETE FROM otp_requests; DELETE FROM rate_limits;");

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  clean();
  const a = await openApp();
  const c = await openApp();
  const tab = (page, n) => page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n })).first();
  const login = async (page, phone) => {
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await page.waitForTimeout(1500);
    await tab(page, /प्रोफ़ाइल/).click();
    await page.waitForTimeout(1000);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1000);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2000);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(2500);
  };
  const skip = async (page, text) => {
    const x = page.getByText(text, { exact: true });
    if (await x.count()) { await x.first().click(); await page.waitForTimeout(1500); }
  };
  const menu = async (label) => {
    await tab(a.page, /Menu|मेनू/).click();
    await a.page.waitForTimeout(1000);
    await a.page.getByText(label, { exact: true }).first().click();
    await a.page.waitForTimeout(1800);
  };
  const tap = async (page, name) => { await page.getByText(name, { exact: true }).locator('visible=true').last().click(); await page.waitForTimeout(1500); };
  const has = async (page, re) => re.test((await page.locator('body').innerText()).replace(/\s+/g, ' '));
  try {
    await login(a.page, admin);
    await skip(a.page, 'बाद में');
    await skip(a.page, 'स्टाफ़ के रूप में लॉगिन करें');
    await menu('My second lock');
    await tap(a.page, 'चालू करें');
    const secret = (await a.page.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText()).replace(/\s/g, '');
    await a.page.locator('input:visible').last().fill(totpAt(secret, totpStep() - 1));
    await tap(a.page, 'पक्का करें');
    const paper = await a.page.getByText(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/).allInnerTexts();
    check(paper.length === 8, `lock on, ${paper.length} paper codes`);
    await shot(a.page, dir, 'lock-paper');

    const again = await openApp();
    await login(again.page, admin);
    check(await has(again.page, /authenticator ऐप खोलें/), 'the next login asks for the second code');
    await shot(again.page, dir, 'lock-ask');
    await again.page.locator('input:visible').last().fill('111111');
    await tap(again.page, 'पैनल खोलें');
    check(await has(again.page, /कोड सही नहीं है/), 'a wrong code is refused');
    await again.page.locator('input:visible').last().fill(paper[0]);
    await tap(again.page, 'पैनल खोलें');
    await again.page.waitForTimeout(2500);
    check(!(await has(again.page, /कोड सही नहीं है|authenticator ऐप खोलें/)), 'a paper code lets him in');
    await again.browser.close();

    await login(c.page, customer);
    await skip(c.page, 'बाद में');
    await tap(a.page, 'मैंने लिख लिए');
    await a.page.goBack().catch(() => undefined);
    await a.page.waitForTimeout(800);
    await menu('People: block / remove');
    await a.page.locator('input:visible').first().fill(customer);
    await tap(a.page, 'खोजें');
    await shot(a.page, dir, 'people');
    check(await has(a.page, /ऑर्डर पूरे/), 'found by number');
    await a.page.getByText('बंद करें', { exact: true }).first().click();
    await a.page.getByLabel('वजह (रिकॉर्ड में रहेगी)').fill('harness');
    await tap(a.page, 'बंद करें');
    check(await has(a.page, /खाता बंद हो गया/), 'blocked');
    await shot(a.page, dir, 'people-blocked');
    let said = '';
    c.page.on('dialog', (d) => { said = d.message(); void d.dismiss(); });
    await tab(c.page, /ऑर्डर/).click();
    await c.page.waitForTimeout(3000);
    check(sql(`SELECT COUNT(*) FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE u.phone LIKE '%${customer}' AND s.revoked_at IS NULL`) === '0', 'no session of his is left');
    check(await has(c.page, /लॉगिन/), `his open app is logged out${said ? ` (${said})` : ''}`);
    await shot(c.page, dir, 'blocked-customer');
    await tap(a.page, 'चालू करें');
    check(await has(a.page, /खाता फिर से चालू है/), 'unblocked');
    for (const p of [a.page, c.page]) check((await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, 'no side scroll');
    const errs = [...a.errors, ...c.errors].filter((e) => !/40[0-9]|Failed to load/.test(e));
    check(errs.length === 0, `console errors: ${errs.length} ${errs[0] ?? ''}`);
  } catch (e) {
    check(false, `ERROR ${String(e).slice(0, 300)}`);
    await shot(a.page, dir, 'people-error').catch(() => undefined);
  } finally {
    clean();
    await a.browser.close();
    await c.browser.close();
  }
  console.log(fail ? `FAILED ${fail}` : 'PASSED');
  process.exit(fail ? 1 : 0);
})();
