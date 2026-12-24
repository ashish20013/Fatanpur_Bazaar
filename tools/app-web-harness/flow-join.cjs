// App flow (v2 P12c, C177): the services stand with the categories — home, rail, shelf list, menu — and every category has its own registration.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  sql(`UPDATE partner_applications SET status='WITHDRAWN' WHERE user_id=${cid} AND status='PENDING'`);
  // another flow may have left a switch off (the API reads them through a 60 s cache)
  const off = sql("SELECT COUNT(*) FROM settings WHERE `key` IN ('feature_rides_enabled','feature_rides_app_enabled','ride_bike_enabled','feature_schools_enabled','feature_doctor_enabled','feature_doctor_app_enabled','feature_partner_apply_enabled') AND value<>'1'");
  if (off !== '0') { sql("UPDATE settings SET value='1' WHERE `key` IN ('feature_rides_enabled','feature_rides_app_enabled','ride_bike_enabled','feature_schools_enabled','feature_doctor_enabled','feature_doctor_app_enabled','feature_partner_apply_enabled')"); await new Promise((r) => setTimeout(r, 61000)); }
  const { browser, page, errors } = await openApp();
  const loc = (t) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true });
  const vis = (t, ms = 8000) => loc(t).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const tap = (t) => loc(t).last().click();
  const tab = (t) => page.getByRole('tab', { name: t }).or(page.getByLabel(new RegExp(`^${t}`))).filter({ visible: true }).last().click();
  try {
    check(await vis('और सेवाएँ'), 'home: services as picture tiles');
    for (const n of ['लिस्ट ऑर्डर', 'शादी-पूजा', 'सवारी', 'वीडियो डॉक्टर', 'स्कूल-कोचिंग', 'रोज़ का प्लान', 'खेती के भाव', 'मंडी भाव', 'सोना-चाँदी']) check((await page.getByLabel(n, { exact: true }).count()) >= 2, `home tile + rail: ${n}`);
    check((await page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth && /cat-/.test(i.src)).length)) === 0, 'every category picture loads');
    await shot(page, dir, 'join-home');
    await page.getByLabel('मंडी भाव', { exact: true }).filter({ visible: true }).last().click();
    check(await vis(/^मंडी भाव.*(दुकान|फ़सल|काम)/), 'mandi rates: its registration at the end');
    await page.goBack();
    await tab('प्रोफ़ाइल');
    check(await vis('सभी श्रेणियाँ और सेवाएँ') && await vis('हमारे साथ जुड़ें'), 'menu: categories and registrations before login');
    await shot(page, dir, 'join-menu');
    await tap('मिस्त्री / मज़दूर रजिस्ट्रेशन');
    check(await vis('घर की सेवाएँ'), 'registration page: categories by work, the tapped one first');
    await shot(page, dir, 'join-page');
    await tap('घर की सेवाएँ');
    check(await vis(/OTP भेजें/), 'a visitor signs in first');
    await page.locator('input:not([type=checkbox]):visible').first().fill(phone);
    await tap(/OTP भेजें/); await page.waitForTimeout(2500);
    await page.locator('input:not([type=checkbox]):visible').first().fill(otp);
    await tap(/लॉगिन करें|आगे बढ़ें|सत्यापित/); await page.waitForTimeout(4000);
    if (await loc('बाद में').count()) { await loc('बाद में').first().click(); await page.waitForTimeout(1200); }
    if (!(await loc('मिस्त्री / मज़दूर रजिस्ट्रेशन').count())) await tab('प्रोफ़ाइल');
    await vis('मिस्त्री / मज़दूर रजिस्ट्रेशन');
    await tap('मिस्त्री / मज़दूर रजिस्ट्रेशन');
    await page.waitForTimeout(800);
    await tap('घर की सेवाएँ');
    check(await vis('श्रेणी: घर की सेवाएँ'), 'the worker form names its category');
    check(!(await page.getByRole('radio').filter({ visible: true }).count()), 'no choice of other roles');
    await shot(page, dir, 'join-form');
    const f = page.locator('input:visible, textarea:visible');
    await f.nth(0).fill('राम लाल'); await f.nth(2).fill('Suwansa');
    await tap('आवेदन भेजें'); await page.waitForTimeout(2000);
    check(sql(`SELECT CONCAT(p.requested_role,':',c.slug) FROM partner_applications p JOIN categories c ON c.id=p.category_id WHERE p.user_id=${cid} AND p.status='PENDING'`) === 'WORKER:ghar-sewa', 'saved with its category');
  } catch (e) { fail++; console.log('ERROR', e.message.split('\n').slice(0, 4).join(' | ')); await shot(page, dir, 'join-error'); }
  sql(`UPDATE partner_applications SET status='WITHDRAWN' WHERE user_id=${cid} AND status='PENDING'`);
  console.log(errors.length ? `errors: ${errors.slice(0, 3)}` : 'no page errors', fail ? `— ${fail} failed` : '— all good');
  await browser.close();
})();
