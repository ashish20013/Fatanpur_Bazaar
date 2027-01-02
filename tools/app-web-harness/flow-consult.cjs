// App flow (v2 P9d-2): (A) the test customer books a doctor (Profile → मेरे परामर्श → doctor list → time → details →
// consent → wallet) and sees it confirmed; (B) the same number as a doctor sees a consultation in the panel and finishes it.
// Sandbox only; roles, flags and rows go back afterwards.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otp = process.env.FB_TEST_OTP;
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const ymd = (n) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const uid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  const other = sql(`SELECT id FROM users WHERE role='CUSTOMER' AND status='ACTIVE' AND id<>${uid} ORDER BY id LIMIT 1`);
  // a doctor who has no login in this run (another customer account made a doctor for the run)
  sql(`UPDATE users SET role='DOCTOR' WHERE id=${other}; DELETE FROM doctor_profiles WHERE user_id IN (${other},${uid}); DELETE FROM doctor_slots WHERE doctor_id IN (${other},${uid})`);
  sql(`INSERT INTO doctor_profiles (user_id,display_name,qualification,speciality,reg_no,council,fee,is_listed,is_available,verified_at) VALUES (${other},'Dr Harness Rao','MBBS','सामान्य चिकित्सक','UPMC-777','UP Medical Council',150,1,1,NOW())`);
  sql(`INSERT INTO doctor_slots (doctor_id,slot_date,start_time,end_time) VALUES (${other},'${ymd(1)}','09:00:00','09:15:00'),(${other},'${ymd(1)}','09:15:00','09:30:00')`);
  sql(`UPDATE wallets SET balance=1000 WHERE user_id=${uid}`);
  sql("UPDATE settings SET value='1' WHERE \\`key\\` IN ('feature_doctor_enabled','feature_doctor_app_enabled')");
  await new Promise((r) => setTimeout(r, 61000)); // the API reads flags through a 60 s settings cache
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const login = async () => {
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
  };
  try {
    await page.waitForTimeout(2000);
    await login();
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1500);
    await page.getByText('मेरे परामर्श', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    await page.getByText('डॉक्टर से परामर्श', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    check((await texts()).includes('Dr Harness Rao'), 'doctor list');
    await page.getByRole('button', { name: /Dr Harness Rao/ }).last().click();
    await page.waitForTimeout(2500);
    await page.getByText('सुबह 9:00', { exact: true }).first().click();
    await page.getByLabel(/उम्र/).first().fill('40');
    await page.getByText('महिला', { exact: true }).first().click();
    await page.getByLabel(/क्या तकलीफ़ है/).first().fill('सिर दर्द दो दिन से');
    await page.getByRole('switch').first().click();
    await shot(page, dir, 'consult-1-book');
    await page.getByText(/परामर्श बुक करें/).last().click();
    await page.waitForTimeout(3000);
    const body = await texts();
    const no = sql(`SELECT consult_number FROM consultations WHERE patient_id=${uid} ORDER BY id DESC LIMIT 1`);
    check(body.includes(no) && body.includes('पक्का'), 'confirmed screen ' + no);
    check(sql(`SELECT balance FROM wallets WHERE user_id=${uid}`) === '850.00', 'wallet 1000 → 850');
    await shot(page, dir, 'consult-2-done');
    // (B) the same number as a doctor, with a consultation from another patient whose time has come
    sql(`UPDATE users SET role='DOCTOR' WHERE id=${uid}; UPDATE consultations SET status='CANCELLED' WHERE doctor_id=${uid} AND status IN ('CONFIRMED','COMPLETED')`);
    sql(`INSERT INTO doctor_profiles (user_id,display_name,qualification,speciality,reg_no,council,fee,is_listed,is_available,verified_at) VALUES (${uid},'Dr Test','MBBS','सामान्य','UPMC-888','UP Medical Council',100,1,1,NOW())`);
    sql(`INSERT INTO doctor_slots (doctor_id,slot_date,start_time,end_time,status) VALUES (${uid},'${ymd(0)}','00:00:00','00:15:00','BOOKED')`);
    const sid = sql('SELECT MAX(id) FROM doctor_slots');
    const no2 = `DC-19990101-${String(Math.floor(Math.random() * 8000) + 1000)}`;
    sql(`INSERT INTO consultations (consult_number,patient_id,doctor_id,slot_id,slot_date,start_time,end_time,patient_name,patient_age,patient_gender,problem_text,consent_at,consent_version,fee,doctor_share,pay_method,amount_paid,status,paid_at) VALUES ('${no2}',${other},${uid},${sid},'${ymd(0)}','00:00:00','00:15:00','Shanti',60,'F','घुटनों में दर्द',NOW(),'TPG2020-v1',100,100,'WALLET',100,'CONFIRMED',NOW())`);
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(31000); // role cache
    await login();
    await page.getByText('अपनी फ़ीस, उपलब्धता और प्रोफ़ाइल', { exact: true }).first().click();
    await page.waitForTimeout(3500);
    check((await texts()).includes('घुटनों में दर्द'), 'doctor sees the consultation');
    await page.getByText('परामर्श पूरा हुआ', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let st = '';
    for (let i = 0; i < 8 && st !== 'COMPLETED'; i++) { st = sql(`SELECT status FROM consultations WHERE consult_number='${no2}'`); if (st !== 'COMPLETED') await page.waitForTimeout(1000); }
    check(st === 'COMPLETED', 'finished in DB');
    await shot(page, dir, 'consult-3-doctor');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(ov <= 0, 'no h-scroll');
    check(errors.length === 0, 'console 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id IN (${uid},${other}); UPDATE doctor_profiles SET is_listed=0 WHERE user_id IN (${uid},${other})`);
    sql("UPDATE settings SET value='0' WHERE \\`key\\` IN ('feature_doctor_enabled','feature_doctor_app_enabled')");
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
