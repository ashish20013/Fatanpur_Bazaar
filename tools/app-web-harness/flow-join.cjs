// App flow (v2 P12c, P13, C183): the services stand in the rail; registration opens from the menu only; the shops line stays above the tabs.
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
    check(await vis('हमारी दुकानें'), 'home: the shops line stands above the tabs');
    check(!(await loc('और सेवाएँ').count()), 'home: no services tiles');
    for (const n of ['लिस्ट ऑर्डर', 'वीडियो डॉक्टर', 'स्कूल-कोचिंग', 'खेती के भाव', 'मंडी भाव', 'सोना-चाँदी']) check((await page.getByLabel(n, { exact: true }).count()) >= 1, `rail: ${n}`);
    for (const n of ['शादी-पूजा', 'रोज़ का प्लान']) check(!(await page.getByLabel(n, { exact: true }).count()), `not in the rail: ${n}`);
    const strip = await loc('हमारी दुकानें').first().boundingBox(); const tabs = await page.getByRole('tab').first().or(page.getByLabel(/^होम/).last()).first().boundingBox();
    check(strip && tabs && strip.y + strip.height <= tabs.y + 1 && strip.y > 600, `shops line right above the tabs (${Math.round(strip?.y ?? 0)} / ${Math.round(tabs?.y ?? 0)})`);
    await shot(page, dir, 'join-home');
    await page.getByLabel('मंडी भाव', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForTimeout(1500);
    check(!(await loc('दुकान रजिस्टर करें').count()), 'mandi rates: no registration card');
    await page.goBack();
    await tab('प्रोफ़ाइल');
    check(await vis('हमारे साथ जुड़ें') && !(await loc('सभी श्रेणियाँ और सेवाएँ').count()), 'menu: registrations before login, no category list');
    check(await vis('रोज़ का प्लान') && await vis('पूजा-शादी (बड़े ऑर्डर की बुकिंग)'), 'menu: daily plan and puja / wedding as text (C185)');
    await shot(page, dir, 'join-menu');
    await tap('मिस्त्री / मज़दूर रजिस्ट्रेशन');
    check(await vis('घर की सेवाएँ') && await vis('कोई और काम') && await vis('सिर्फ़ डिलीवरी का काम'), 'registration page: every kind of work, with a way in for what no category covers');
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
