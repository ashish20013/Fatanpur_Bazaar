// App flow (31 Dec: C292 roles, customer care box, notification card): the Global Admin gives one number three kinds of work, that
// person switches between them, one is taken away while his app is open. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_ADMIN_PHONE: admin, FB_CUSTOMER_PHONE: customer, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const id = sql(`SELECT id FROM users WHERE phone LIKE '%${customer}' LIMIT 1`);
const back = () => sql(`DELETE FROM user_roles WHERE user_id=${id}; UPDATE users SET role='CUSTOMER' WHERE id=${id}; DELETE FROM sellers WHERE user_id=${id} AND slug LIKE 'dukan-${id}-%'; DELETE FROM staff_profiles WHERE user_id=${id}; UPDATE settings SET value='1' WHERE \`key\`='feature_support_chat_enabled';`);

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  back();
  const a = await openApp();
  const c = await openApp();
  const vis = (l) => l.filter({ visible: true });
  const tab = (page, n) => vis(page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n }))).last();
  const has = (page, re) => vis(page.getByText(re)).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
  const tap = async (page, name) => { await vis(page.getByText(name, { exact: true })).last().click(); await page.waitForTimeout(1300); };
  const login = async (page, phone) => {
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await page.waitForTimeout(1500);
    await tab(page, /प्रोफ़ाइल/).click(); await page.waitForTimeout(900);
    await tap(page, 'लॉगिन करें');
    await vis(page.locator('input')).first().fill(phone);
    await vis(page.getByText(/OTP भेजें/)).first().click(); await page.waitForTimeout(2000);
    await vis(page.locator('input')).first().fill(otp);
    await vis(page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/)).last().click(); await page.waitForTimeout(2500);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(900); }
  };
  const works = async (work, on) => {
    const row = vis(a.page.getByText(work, { exact: true })).last().locator('xpath=../..');
    await vis(row.getByText(on ? 'दें' : 'हटाएँ', { exact: true })).first().click(); await a.page.waitForTimeout(400);
    await a.page.getByLabel('वजह (रिकॉर्ड में रहेगी)').last().fill('harness');
    await shot(a.page, dir, 'work-ask');
    await vis(row.getByText(on ? 'दें' : 'हटाएँ', { exact: true })).last().click(); await a.page.waitForTimeout(1500);
  };
  const home = c.page.url();
  sql("UPDATE orders SET status='CANCELLED' WHERE status='CONFIRMED'"); // no alert of an old order over the admin's page
  try {
    await login(a.page, admin);
    await vis(a.page.locator('[data-testid="choose-ADMIN"]')).click(); await a.page.waitForTimeout(2500);
    const skip = a.page.getByLabel('बंद करें'); if (await vis(skip).count()) await vis(skip).last().click();
    await tab(a.page, /Menu|मेनू/).click(); await a.page.waitForTimeout(800);
    await a.page.locator('[data-testid="menu-AdminRoles"]').click(); await a.page.waitForTimeout(1200);
    await vis(a.page.locator('input')).first().fill(customer);
    await tap(a.page, 'खोजें');
    check(await has(a.page, 'डिलीवरी बॉय / राइडर'), 'found by number, his works are listed');
    for (const w of ['डिलीवरी बॉय / राइडर', 'दुकानदार', 'मिस्त्री / मज़दूर']) await works(w, true);
    check(sql(`SELECT role FROM users WHERE id=${id}`) === 'DELIVERY_BOY' && sql(`SELECT GROUP_CONCAT(role ORDER BY role) FROM user_roles WHERE user_id=${id}`) === 'SELLER,WORKER', 'three kinds of work on one number');
    await shot(a.page, dir, 'work-roles');

    await login(c.page, customer);
    for (const r of ['DELIVERY_BOY', 'SELLER', 'WORKER']) check(await vis(c.page.locator(`[data-testid="choose-${r}"]`)).count() === 1, `he is asked: ${r}`);
    await shot(c.page, dir, 'work-choose');
    await vis(c.page.locator('[data-testid="choose-SELLER"]')).click(); await c.page.waitForTimeout(2500);
    check(await has(c.page, 'काम बदलें'), 'his shop is open, the switch is at its foot');
    await shot(c.page, dir, 'work-shop');
    await vis(c.page.locator('[data-testid="work-DELIVERY_BOY"]')).click(); await c.page.waitForTimeout(2500);
    check(await has(c.page, /ड्यूटी/), 'one tap: the rider panel');
    await shot(c.page, dir, 'work-rider');
    await works('डिलीवरी बॉय / राइडर', false);
    await c.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await c.page.waitForTimeout(3000);
    check(!(await vis(c.page.getByText(/ड्यूटी/)).count()), 'taken away: the rider panel is gone from his open app');
    await shot(c.page, dir, 'work-taken');
    const me = sql(`SELECT GROUP_CONCAT(role) FROM user_roles WHERE user_id=${id}`);
    check(sql(`SELECT role FROM users WHERE id=${id}`) === 'SELLER' && me === 'WORKER', 'the other two stay');

    // the box
    const shop = vis(c.page.getByText('ग्राहक के रूप में खरीदें', { exact: true })); if (await shop.count()) { await shop.last().click(); await c.page.waitForTimeout(2500); }
    await vis(c.page.getByRole('button', { name: /कस्टमर केयर से बात करें/ })).last().click(); await c.page.waitForTimeout(1800);
    const box = await vis(c.page.getByTestId('care-close')).locator('xpath=../..').boundingBox();
    const size = c.page.viewportSize();
    check(box && box.width <= 340 && box.height <= 445 && box.x + box.width > size.width - 14 && box.y > 60 && box.y + box.height < size.height - 60, `customer care: a small box, right and in the middle (${JSON.stringify(box)} of ${size.width}×${size.height})`);
    await shot(c.page, dir, 'work-care');
    await vis(c.page.getByTestId('care-close')).click(); await c.page.waitForTimeout(800);
    check(!(await vis(c.page.getByTestId('care-close')).count()), 'and × closes it');
    // notifications: one small card on the page where he waits, nothing on opening the app
    await tab(c.page, /ऑर्डर/).click(); await c.page.waitForTimeout(2000);
    check(!(await vis(c.page.getByText('ऑर्डर कहाँ पहुँचा, फ़ोन पर बता दें?')).count()), 'nothing asked while he only looks around');
    // his own panel has asked already; here he is a customer on a phone that was never asked
    await c.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('notifAskedAt')) localStorage.removeItem(k); globalThis.__FB_PHONE__.calls.length = 0; });
    await vis(c.page.getByText(/FB-\d{8}-\d+/)).first().click();
    await c.page.waitForTimeout(2500);
    const calls = (n) => c.page.evaluate((x) => globalThis.__FB_PHONE__.calls.filter((y) => y[0] === x).length, n);
    check((await calls('requestPermission')) === 1 && !(await vis(c.page.getByText('हाँ, बताएँ')).count()), 'on his order the phone asks once by itself, nothing of ours on top');
    // he said no; a week later one line of ours
    await c.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('notifAskedAt')) localStorage.setItem(k, String(Date.now() - 8 * 86400000)); });
    await c.page.goto(home); await c.page.waitForTimeout(2500); await login(c.page, customer);
    const again = vis(c.page.getByText('ग्राहक के रूप में लॉगिन करें', { exact: true })); if (await again.count()) { await again.last().click(); await c.page.waitForTimeout(2000); }
    // C316: he is back on his profile, which names his last order too, so go to the order itself
    await tab(c.page, /ऑर्डर/).click(); await c.page.waitForTimeout(2000); await vis(c.page.getByText(/FB-\d{8}-\d+/)).first().click(); await c.page.waitForTimeout(1500);
    check(await has(c.page, 'ऑर्डर कहाँ पहुँचा, फ़ोन पर बता दें?'), 'a week later: one line, yes or not now');
    await shot(c.page, dir, 'work-notify');
    await tap(c.page, 'हाँ, बताएँ');
    check((await calls('openSettings')) === 1 && !(await vis(c.page.getByText('हाँ, बताएँ')).count()), 'one press: the switch page of the phone');
    for (const p of [a, c]) { const bad = p.errors.filter((e) => !/40[0349]|Failed to load resource/.test(e)); check(!bad.length, `no page errors ${bad.slice(0, 2).join(' | ')}`); }
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 700)); await shot(a.page, dir, 'work-err-a'); await shot(c.page, dir, 'work-err-c'); fail++;
  }
  back();
  await a.browser.close(); await c.browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
