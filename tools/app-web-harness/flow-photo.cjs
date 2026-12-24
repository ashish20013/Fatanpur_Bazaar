// App flow (v2 P11e, A46): photo of a list → the phone reads it (stand-in) → box → cart; a photo it cannot read → login →
// customer care → the answer opens in the box. FB_ROLE=admin runs the staff screen. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_CUSTOMER_PHONE: phone, FB_ADMIN_PHONE: adm, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body, method } = {}) => (await fetch(API + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  let staff;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  await j('/auth/otp/send', { body: { phone: adm } });
  const at = (await j('/auth/otp/verify', { body: { phone: adm, otp } })).data.accessToken;
  await j('/admin/settings', { token: at, method: 'PUT', body: { changes: { feature_list_shopping_enabled: '1', feature_list_photo_enabled: '1' }, confirm: true } });
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  sql(`DELETE FROM list_photos; DELETE FROM otp_requests; DELETE FROM rate_limits`);
  const { browser, page, errors } = await openApp();
  const vis = (t, ms = 8000) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).first().click();
  const box = () => page.getByLabel('आपकी लिस्ट').filter({ visible: true }).inputValue();
  try {
    await tap('पूरी लिस्ट बोलकर या लिखकर मंगाएं');
    await page.getByLabel('आपकी लिस्ट').fill('namak 1');
    await page.evaluate(() => { globalThis.__FB_READ__ = [{ text: '2 किलो', x: 200, y: 12, h: 20 }, { text: '1. आलू', x: 5, y: 10, h: 20 }, { text: '2. प्याज 1 किलो', x: 5, y: 50, h: 20 }]; });
    await tap('पर्ची की फ़ोटो खींचें');
    check(await vis(/जो पढ़ पाए, ऊपर लिख दिया है/), 'read on the phone: told to check it');
    check((await box()) === 'namak 1\nआलू 2 किलो\nप्याज 1 किलो', 'rows joined, his own line kept');
    check(sql('SELECT COUNT(*) FROM list_photos') === '0', 'the photo did not leave the phone');
    await shot(page, dir, 'photo-read');
    await page.evaluate(() => { globalThis.__FB_READ__ = { code: 'WAIT' }; });
    await tap('फ़ोन से फ़ोटो चुनें');
    check(await vis(/डाउनलोड हो रहा है/), 'reader not on the phone yet: told so');
    await page.evaluate(() => { globalThis.__FB_READ__ = []; });
    await tap('फ़ोन से फ़ोटो चुनें');
    check(await vis(/फ़ोन यह पर्ची नहीं पढ़ पाया/), 'nothing readable: told so');
    await tap('फ़ोटो भेजने के लिए लॉगिन करें');
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().waitFor({ timeout: 8000 });
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).filter({ visible: true }).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    if (!(await vis('पर्ची की फ़ोटो खींचें', 2000))) await tap('पूरी लिस्ट बोलकर या लिखकर मंगाएं');
    check((await box()).startsWith('namak 1\nआलू'), 'after login the list is still there');
    if (!(await vis('फ़ोटो भेजें', 1500))) { await tap('फ़ोन से फ़ोटो चुनें'); await vis(/फ़ोन यह पर्ची नहीं पढ़ पाया/); }
    await tap('फ़ोटो भेजें');
    check(await vis(/फ़ोटो मिल गई/), 'sent to customer care');
    check(await vis('आपकी पर्ची पढ़ी जा रही है…'), 'waiting is shown');
    const id = sql(`SELECT MAX(id) FROM list_photos WHERE user_id=${cid}`);
    await j(`/admin/list-photos/${id}/reply`, { token: at, body: { text: 'चीनी 1 किलो' } });
    // the notification, from the list of notifications
    await page.goBack().catch(() => undefined);
    await page.waitForTimeout(800);
    await tap('प्रोफ़ाइल');
    await tap('सूचनाएं');
    await tap('आपकी लिस्ट तैयार है');
    check(await vis(/हमने पर्ची से यह लिखा है/), 'the notification opens the list');
    check(/चीनी 1 किलो$/.test(await box()), `answer is in the box: ${(await box()).replace(/\n/g, ' | ')}`);
    await tap('सामान देखें');
    check(await vis('जाँच लें'), 'same check screen as a typed list');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    // customer care on the phone: the picture opens, the list goes back
    sql(`INSERT INTO list_photos (user_id, photo_path) SELECT user_id, photo_path FROM list_photos WHERE id=${id}`);
    const next = sql('SELECT MAX(id) FROM list_photos');
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    staff = await openApp();
    const s = staff.page;
    const stap = (t) => s.getByText(t, { exact: true }).filter({ visible: true }).first().click();
    const svis = (t) => s.getByText(t, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    await s.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(s.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await stap('लॉगिन करें');
    await s.getByText(/OTP भेजें/).filter({ visible: true }).first().waitFor({ timeout: 8000 });
    await s.locator('input:visible').first().fill(adm);
    await s.getByText(/OTP भेजें/).filter({ visible: true }).first().click();
    await s.waitForTimeout(2500);
    await s.locator('input:visible').first().fill(otp);
    await s.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).filter({ visible: true }).last().click();
    await s.waitForTimeout(4000);
    const asStaff = s.getByText(/स्टाफ़ के रूप में|एडमिन पैनल|पैनल/).filter({ visible: true });
    if (await asStaff.count()) { await asStaff.first().click(); await s.waitForTimeout(2000); }
    await s.getByRole('tab', { name: 'Menu' }).or(s.getByRole('link', { name: 'Menu' })).first().click();
    await stap('List photos');
    await stap('Show photo (recorded)');
    check(await s.getByLabel(`List photo ${next}`).waitFor({ timeout: 5000 }).then(() => true, () => false), 'staff: photo area opens');
    await s.getByLabel(`List ${next}`, { exact: true }).fill('आलू 5 किलो');
    await shot(s, dir, 'photo-staff');
    await stap('Send to customer');
    check(await svis('Sent to the customer'), 'staff: list sent');
    check(sql(`SELECT CONCAT(status,'|',reply_text) FROM list_photos WHERE id=${next}`) === 'READY|आलू 5 किलो', 'saved');
    // the browser stand-in for <Image> cannot send the login header the phone sends, so the picture itself answers 401 here
    errors.push(...staff.errors.filter((e) => !/401/.test(e)));
    check(errors.length === 0, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-300));
    await page.screenshot({ path: `${dir}/photo-error.png` });
    fail++;
  } finally {
    await browser.close();
    await staff?.browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
