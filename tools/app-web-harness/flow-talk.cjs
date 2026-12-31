// App + website (31 Dec: C299 rings, C300 a ride for later, C301 who talks to whom). Customer books a bike for tomorrow in the app →
// our rider says he is busy → comes back and takes it → chat and call buttons on both sides → the owner shuts the call, then the chat,
// in his app: the buttons go → a mistri's card carries chat and call → the same pages on the website. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_ADMIN_PHONE: admin, FB_CUSTOMER_PHONE: customer, FB_RIDER_PHONE: rider, FB_TEST_OTP: otp } = process.env;
const WEB = process.env.FB_WEB || 'http://127.0.0.1:3001';
const API = 'http://127.0.0.1:3100/v1';
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const j = async (path, { token, body, method } = {}) => (await fetch(API + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) })).json();
const idOf = (p) => sql(`SELECT id FROM users WHERE phone LIKE '%${p}'`);
const [cid, rid] = [idOf(customer), idOf(rider)];
const clean = () => sql(`DELETE FROM talk_rules; UPDATE rides SET status='CANCELLED' WHERE (customer_id=${cid} OR rider_id=${rid}) AND status NOT IN ('COMPLETED','CANCELLED','EXPIRED');
  UPDATE ride_vehicles SET status='ARCHIVED', reg_no=CONCAT('X', id, 'H') WHERE rider_id=${rid}; UPDATE work_ads SET archived_at=NOW() WHERE worker_id=${rid}; DELETE FROM user_roles WHERE user_id=${rid} AND role='WORKER';
  UPDATE deals SET status='CANCELLED' WHERE customer_id=${cid} AND provider_id=${rid}; DELETE FROM kyc_documents WHERE user_id=${rid} AND file_path='harness'; UPDATE orders SET status='CANCELLED' WHERE status='CONFIRMED';`);

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  clean();
  sql(`INSERT INTO ride_vehicles (rider_id, kind, reg_no, model, seats, status) VALUES (${rid}, 'BIKE', 'UP72HT4040', 'Harness bike', 1, 'APPROVED')`);
  const vid = sql("SELECT id FROM ride_vehicles WHERE reg_no='UP72HT4040'");
  for (const k of ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR']) sql(`INSERT INTO ride_vehicle_docs (vehicle_id, rider_id, kind, expires_on, file_path, file_mime, file_size, status) VALUES (${vid}, ${rid}, '${k}', DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'harness', 'image/webp', 1, 'ACCEPTED')`);
  sql(`INSERT INTO user_roles (user_id, role) VALUES (${rid}, 'WORKER'); INSERT INTO worker_profiles (user_id, is_available) VALUES (${rid}, 1) ON DUPLICATE KEY UPDATE is_available=1;
    INSERT INTO kyc_documents (user_id, kind, file_path, file_mime, file_size, status) VALUES (${rid}, 'AADHAAR', 'harness', 'image/webp', 1, 'ACCEPTED');
    INSERT INTO work_ads (worker_id, type_id, title, price_mode, price, unit, is_on, refreshed_at) VALUES (${rid}, 1, 'घर की वायरिंग', 'FIXED', 400, 'JOB', 1, NOW());
    UPDATE staff_profiles SET is_available=1, ride_only=0 WHERE user_id=${rid}; UPDATE wallets SET balance=1000 WHERE user_id=${cid};
    UPDATE settings SET value='1' WHERE \`key\` IN ('feature_rides_enabled','feature_rides_app_enabled','ride_bike_enabled','feature_support_chat_enabled','feature_voice_call_enabled','chat_offline_send_enabled','feature_work_booking_enabled');`);
  await new Promise((r) => setTimeout(r, 61000)); // the API keeps settings for 60 s
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
  await j('/auth/otp/send', { body: { phone: rider } });
  const rt = (await j('/auth/otp/verify', { body: { phone: rider, otp } })).data.accessToken;

  const c = await openApp();
  const a = await openApp();
  const vis = (l) => l.filter({ visible: true });
  const tab = (page, n) => vis(page.getByRole('tab', { name: n }).or(page.getByRole('link', { name: n }))).last();
  const has = (page, x, ms = 8000) => vis(page.getByText(x)).first().waitFor({ timeout: ms }).then(() => true, () => false);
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
  const chatBtn = () => vis(c.page.getByRole('button', { name: 'राइडर से बात करें' }));
  const callBtn = () => vis(c.page.getByRole('button', { name: 'कॉल करें' }));
  let no = '';
  try {
    await login(c.page, customer);
    await tab(c.page, /होम/).click(); await c.page.waitForTimeout(2500);
    await vis(c.page.getByText('सवारी', { exact: true })).first().click(); await c.page.waitForTimeout(2500);
    await tap(c.page, 'नक्शे पर जगह चुनें');
    const vp = c.page.viewportSize();
    await c.page.waitForTimeout(1500);
    await c.page.mouse.move(vp.width / 2, vp.height / 2); await c.page.mouse.down();
    for (let i = 1; i <= 12; i++) await c.page.mouse.move(vp.width / 2 - i * 12, vp.height / 2 + i * 12, { steps: 2 });
    await c.page.mouse.up(); await c.page.waitForTimeout(500);
    await tap(c.page, 'यही सही जगह है');
    check(await has(c.page, 'जहाँ जाना है, उस जगह का नाम लिखें।'), 'a grey button says what is missing');
    await c.page.getByLabel(/उस जगह का नाम/).fill('रानीगंज बस अड्डा');
    await tap(c.page, 'दिन और समय चुनें');
    await tap(c.page, 'कल');
    await tap(c.page, 'दोपहर 1:00');
    await shot(c.page, dir, 'talk-later-app');
    await tap(c.page, 'किराया देखें');
    check(await has(c.page, /कल · दोपहर 1:00/), 'the day and time stand beside the fare');
    await vis(c.page.getByText(/^सवारी बुक करें · ₹/)).click(); await c.page.waitForTimeout(3500);
    no = sql(`SELECT ride_number FROM rides WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`);
    check(sql(`SELECT HOUR(starts_at)=13 AND DATE(starts_at)=DATE_ADD(CURDATE(), INTERVAL 1 DAY) FROM rides WHERE ride_number='${no}'`) === '1', 'booked for tomorrow, one o’clock');
    check((await callBtn().count()) === 0 && (await chatBtn().count()) === 0, 'no rider yet: no buttons');

    const offered = async () => (await j('/rider/rides', { token: rt })).data.offers.some((o) => o.rideNumber === no);
    check(await offered(), 'our own rider has it first');
    check((await j(`/rider/rides/${no}/decline`, { token: rt, body: {} })).ok && !(await offered()), 'he is busy: it is not on his screen any more');
    sql(`DELETE FROM job_declines WHERE user_id=${rid}`);
    check((await j(`/rider/rides/${no}/accept`, { token: rt, body: {} })).ok, 'somebody takes it');
    await c.page.waitForTimeout(11500);
    check((await callBtn().count()) > 0 && (await chatBtn().count()) > 0, 'the customer sees chat and call on his booking');
    await shot(c.page, dir, 'talk-ride-app');

    await login(a.page, admin);
    await vis(a.page.locator('[data-testid="choose-ADMIN"]')).click(); await a.page.waitForTimeout(2500);
    const skip = a.page.getByLabel('बंद करें'); if (await vis(skip).count()) await vis(skip).last().click();
    await tab(a.page, /Menu|मेनू/).click(); await a.page.waitForTimeout(800);
    await a.page.locator('[data-testid="menu-AdminTalk"]').click(); await a.page.waitForTimeout(1800);
    await shot(a.page, dir, 'talk-admin-app');
    const card = vis(a.page.getByText(/^(Ride: customer ↔ rider|सवारी: ग्राहक ↔ राइडर)$/)).last().locator('xpath=..');
    const off = async (n) => { await card.getByText(/^(Off|बंद)$/).nth(n).click(); await a.page.waitForTimeout(1500); };
    const again = async () => { await c.page.evaluate(() => globalThis.__fbPush('open', { data: { link: '/mera/rides' } })); await c.page.waitForTimeout(1500); await c.page.evaluate((n) => globalThis.__fbPush?.('open', { data: { link: `/mera/rides/${n}` } }), no); await c.page.waitForTimeout(2500); };
    await off(1);
    check(sql("SELECT CONCAT(IFNULL(chat_by,'-'), call_by) FROM talk_rules WHERE service='RIDE' AND scope='ALL'") === '-OFF', 'the owner shuts the call for rides');
    await again();
    check((await callBtn().count()) === 0 && (await chatBtn().count()) > 0, 'the call button is gone, the chat is there');
    await off(0);
    await again();
    check((await callBtn().count()) === 0 && (await chatBtn().count()) === 0, 'chat shut too: no button at all');
    await shot(c.page, dir, 'talk-ride-off-app');
    sql('DELETE FROM talk_rules');

    // the mistri
    await c.page.evaluate(() => globalThis.__fbPush?.('open', { data: { link: '/sevayen/bijli-mistri' } })); await c.page.waitForTimeout(3000);
    check(await has(c.page, 'घर की वायरिंग'), 'his work is in the list');
    await shot(c.page, dir, 'talk-mistri-app');
    check((await vis(c.page.getByText('चैट करें', { exact: true })).count()) > 0 && (await callBtn().count()) > 0, 'chat and call stand on his card');
    await vis(c.page.getByText('चैट करें', { exact: true })).first().click(); await c.page.waitForTimeout(2000);
    check(sql(`SELECT COUNT(*) FROM deals WHERE customer_id=${cid} AND provider_id=${rid} AND status<>'CANCELLED'`) === '1', 'one tap: the talk with him is open');
    await shot(c.page, dir, 'talk-mistri-room-app');

    // the website
    const w = await a.browser.newContext({ viewport: { width: 360, height: 780 } });
    const p = await w.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await p.goto(`${WEB}/login`); await p.getByLabel(/मोबाइल नंबर/).fill(customer); await p.getByRole('button', { name: /OTP भेजें/ }).click();
    await p.getByLabel('OTP', { exact: true }).fill(otp); await p.getByRole('button', { name: /आगे बढ़ें/ }).click(); await p.waitForTimeout(3000);
    const web = async (path, name) => { await p.goto(WEB + path); await p.waitForTimeout(2500); await p.screenshot({ path: `${dir}/${name}.png`, fullPage: true }); return p.evaluate(() => document.documentElement.scrollWidth - innerWidth); };
    check((await web(`/mera/rides/${no}`, 'talk-ride-web')) <= 0 && (await p.getByRole('button', { name: 'कॉल करें' }).count()) > 0, 'website: chat and call on the ride page');
    check((await web('/sevayen/bijli-mistri', 'talk-mistri-web')) <= 0 && (await p.getByRole('button', { name: 'कॉल करें' }).count()) > 0 && (await p.getByRole('button', { name: 'चैट करें' }).count()) > 0, 'website: chat and call on the mistri’s card');
    await web('/sawari', 'talk-later-web');
    await p.getByRole('radio', { name: 'दिन और समय चुनें' }).or(p.getByText('दिन और समय चुनें')).first().click(); await p.waitForTimeout(800);
    await p.screenshot({ path: `${dir}/talk-later-web.png`, fullPage: true });
    check((await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'website: choosing a day, no sideways scroll');
    const g = await a.browser.newContext({ viewport: { width: 1200, height: 900 } }); const q = await g.newPage();
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
    await q.goto(`${WEB}/login`); await q.getByLabel(/मोबाइल नंबर/).fill(admin); await q.getByRole('button', { name: /OTP भेजें/ }).click();
    await q.getByLabel('OTP', { exact: true }).fill(otp); await q.getByRole('button', { name: /आगे बढ़ें/ }).click(); await q.waitForTimeout(2000);
    await q.getByRole('button', { name: 'एडमिन' }).click(); await q.waitForURL('**/admin'); await q.goto(`${WEB}/admin/talk`); await q.waitForTimeout(1500);
    await q.screenshot({ path: `${dir}/talk-admin-web.png`, fullPage: true });
    check(/Who may start a chat|चैट कौन शुरू करे/.test(await q.locator('#main').innerText()), 'website: the owner’s page');
    await p.goto(`${WEB}/admin/talk`); await p.waitForTimeout(1200);
    check(!p.url().includes('/admin/talk'), 'a customer cannot open it');
    for (const x of [a, c]) { const bad = x.errors.filter((e) => !/40[0349]|Failed to load resource/.test(e)); check(!bad.length, `no page errors ${bad.slice(0, 2).join(' | ')}`); }
    check(!errs.length, `website: no page errors ${errs.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 600)); await shot(a.page, dir, 'talk-err-a'); await shot(c.page, dir, 'talk-err-c'); fail++;
  }
  clean();
  sql("UPDATE settings SET value='0' WHERE `key` IN ('feature_rides_enabled','feature_rides_app_enabled','ride_bike_enabled')");
  await a.browser.close(); await c.browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})();
