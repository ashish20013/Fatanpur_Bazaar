// App flow (C273): the notice board. FB_ROLE customer: fertiliser news with a vote by another person, land (standing on it), chat, "wrong",
// a CSC centre registers; admin: Menu → Notice board → a reported post is shown again, a scheme is posted.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_TEST_OTP: otp, FB_ROLE: role } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const { browser, page, errors } = await openApp({ gps: { lat: 25.7441234, lng: 81.9571234, accuracy: 9 } });
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  /** an order nobody took rings in front of everything else; he says he will see to it */
  const quiet = async () => { const b = page.getByText('मैं इंतज़ाम करूँगा', { exact: true }).filter({ visible: true }); if (await b.count()) { await b.first().click(); await page.waitForTimeout(1200); } };
  const tap = async (name, wait = 1200) => { await quiet(); await page.getByText(name, { exact: true }).filter({ visible: true }).last().click(); await page.waitForTimeout(wait); };
  const fill = (label, v) => page.getByLabel(label).filter({ visible: true }).last().fill(v);
  const login = async () => {
    await toTabs();
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await tap('लॉगिन करें');
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
  };
  const tabs = page.getByRole('tab', { name: /होम/ }).or(page.getByRole('link', { name: /होम/ })).filter({ visible: true });
  const toTabs = async () => { for (let i = 0; i < 8 && !(await tabs.count()); i++) { await page.goBack().catch(() => undefined); await page.waitForTimeout(900); } };
  const home = async () => { await toTabs(); await page.getByRole('tab', { name: /होम/ }).or(page.getByRole('link', { name: /होम/ })).first().click(); await page.waitForTimeout(1500); };
  const category = async (name) => { await home(); await page.getByText(name, { exact: true }).filter({ visible: true }).first().click(); await page.waitForTimeout(2200); };
  try {
    await page.waitForTimeout(2500);
    if (role === 'admin') {
      await login();
      const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
      if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
      await page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first().click();
      await page.waitForTimeout(1500);
      await tap('Notice board', 2500);
      check((await texts()).includes('Said to be wrong: 3'), 'the reported land waits for him');
      await shot(page, dir, 'board-admin');
      await tap('It is fine, show it again', 2500);
      check(sql("SELECT status FROM board_posts WHERE title='दूसरे का खेत'") === 'LIVE', 'shown again');
      await tap('Post a scheme', 2500);
      for (const x of ['राज्य सरकार', 'किसान']) await tap(x, 200);
      await fill('योजना का नाम', 'बीज अनुदान');
      await fill('जानकारी', 'आधा दाम सरकार देगी, ब्लॉक पर मिलेगा');
      await fill('सरकारी वेबसाइट का लिंक', 'https://upagriculture.up.gov.in/');
      await shot(page, dir, 'board-admin-form');
      await tap('डालें', 2500);
      check(sql("SELECT CONCAT(part,'|',status) FROM board_posts WHERE title='बीज अनुदान'") === 'STATE|LIVE', 'scheme posted from the phone');
    } else {
      sql("DELETE FROM board_posts; DELETE FROM board_posters; DELETE FROM audit_logs WHERE action LIKE 'board.%'; DELETE FROM kyc_documents WHERE kind='CSC_ID';");
      const other = sql("SELECT id FROM users WHERE role='CUSTOMER' AND status='ACTIVE' AND phone NOT LIKE '%" + phone + "' LIMIT 1");
      sql(`INSERT INTO board_posts (kind,part,title,slug,village_text,status,created_by,lat,lng,accuracy_m,area,area_unit,price,expires_on) VALUES ('KHAD','DAP','हार्नेस गोदाम','harness-godam','गुरा','LIVE',${other},NULL,NULL,NULL,NULL,NULL,NULL,CURDATE()+INTERVAL 30 DAY),('LAND','KHET','दूसरे का खेत','dusre-ka-khet','गुरा','LIVE',${other},25.75,81.95,10,3,'BIGHA',900000,NULL);`);
      await category('खाद-गोदाम');
      check((await texts()).includes('हार्नेस गोदाम'), 'a guest reads the news');
      await login();
      await category('खाद-गोदाम');
      await shot(page, dir, 'board-khad');
      await tap('अभी मिल रही है', 1500);
      check((await texts()).includes('1 ने कहा मिल रही है'), 'his word is counted');
      await tap('सूचना डालें', 2500);
      await tap('डालें');
      check((await texts()).includes('यह भरना ज़रूरी है'), 'an empty form says what is missing');
      await tap('NPK', 200);
      await fill('गोदाम / समिति / दुकान का नाम', 'गुरा समिति');
      await fill(/दूसरा गाँव/, 'गुरा');
      await tap('डालें', 2500);
      check(sql("SELECT part FROM board_posts WHERE title='गुरा समिति'") === 'NPK', 'news posted');
      await shot(page, dir, 'board-mine');

      await category('खेत-ज़मीन');
      await tap('अपनी ज़मीन डालें', 2500);
      await fill(/एक लाइन में/, 'नहर वाला खेत');
      await fill(/दूसरा गाँव/, 'नाथका पूरा');
      await fill('रकबा', '1.5');
      await tap('डालें');
      check(sql("SELECT COUNT(*) FROM board_posts WHERE title='नहर वाला खेत'") === '0', 'not without standing on it');
      await tap('मैं ज़मीन पर खड़ा हूँ, लोकेशन लें', 6000);
      check((await texts()).includes('लोकेशन मिल गई'), 'location taken');
      await shot(page, dir, 'board-land-form');
      await tap('डालें', 2500);
      check(sql("SELECT CONCAT(lat,' ',lng) FROM board_posts WHERE title='नहर वाला खेत'").startsWith('25.7441234'), 'listed at the exact point');

      await category('खेत-ज़मीन');
      await tap('दूसरे का खेत', 2500);
      check((await texts()).includes('₹9 लाख'), 'price in lakh');
      await shot(page, dir, 'board-land');
      await tap('ग़लत है', 500);
      await tap('ग़लत है', 1500);
      check(sql("SELECT reports FROM board_posts WHERE title='दूसरे का खेत'") === '1', '"wrong" counted');
      await tap('बेचने वाले से बात करें', 2500);
      check((await texts()).includes('दूसरे का खेत'), 'the chat names the land');
      await page.locator('textarea:visible').last().fill('राम राम');
      await tap('भेजें', 1800);
      check(sql("SELECT COUNT(*) FROM conversations WHERE kind='LAND' AND last_preview IS NOT NULL") !== '0', 'message sent');
      sql("UPDATE board_posts SET reports=3, status='PENDING', reason='REPORTED' WHERE title='दूसरे का खेत'"); // for the admin's turn

      await category('नौकरी');
      await tap('CSC रजिस्ट्रेशन', 2500);
      await fill('केंद्र का नाम', 'गुरा जन सेवा केंद्र');
      await fill('CSC ID', '123456789012');
      await fill('गाँव', 'गुरा');
      await tap('आवेदन भेजें', 2500);
      check(sql('SELECT status FROM board_posters') === 'PENDING', 'centre registered');
      await shot(page, dir, 'board-csc');
      check((await texts()).includes('CSC का प्रमाण-पत्र'), 'asked for its papers');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(wide <= 0, 'no horizontal scroll');
    }
    check(errors.length === 0, 'console errors 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', e.message.slice(0, 400));
    await shot(page, dir, 'board-error').catch(() => undefined);
    fail++;
  } finally {
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
