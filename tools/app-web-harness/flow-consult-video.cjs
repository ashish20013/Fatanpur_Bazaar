// App flow (v2 P9d-3): the patient in the app starts the consultation's VIDEO call; the doctor answers on the website;
// both get a picture (fake cameras), the countdown runs, the app hangs up. Sandbox only (rows and roles go back).
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const adm = process.env.FB_ADMIN_PHONE;
const otp = process.env.FB_TEST_OTP;
const WEB = process.env.FB_WEB || 'http://127.0.0.1:3001';
const sql = (q) => execSync(`mysql --default-character-set=utf8mb4 -uroot fb_dev -N -e "${q}"`).toString().trim();
const ist = (m) => { const s = new Date(Date.now() + 5.5 * 3600e3 + m * 6e4).toISOString(); return [s.slice(0, 10), `${s.slice(11, 16)}:00`]; };
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const envFile = process.env.FB_LOCAL_ENV;
  const phones = envFile ? (fs.readFileSync(envFile, 'utf8').match(/^TEST_LOGIN_PHONES=(.*)$/m)?.[1] ?? '').split(',').map((s) => s.trim()) : [];
  const docPhone = phones.find((p) => p && p !== phone && p !== adm);
  if (!docPhone) { console.log('  ✗ needs FB_LOCAL_ENV with a third test phone'); console.log('FAIL 1'); return; }
  const pid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone.slice(-10)}' LIMIT 1`);
  const did = sql(`SELECT id FROM users WHERE phone LIKE '%${docPhone}' LIMIT 1`);
  sql(`UPDATE users SET role='DOCTOR' WHERE id=${did}; DELETE FROM doctor_profiles WHERE user_id=${did}; DELETE FROM doctor_slots WHERE doctor_id=${did}; UPDATE consultations SET status='CANCELLED' WHERE doctor_id=${did} AND status IN ('CONFIRMED','COMPLETED')`);
  sql(`INSERT INTO doctor_profiles (user_id,display_name,qualification,speciality,reg_no,council,fee,is_listed,is_available,verified_at) VALUES (${did},'Dr Video Rao','MBBS','GP','UPMC-555','UP Medical Council',100,1,1,NOW())`);
  const [d0, s0] = ist(5); const [d1, e1] = ist(20); const e0 = d1 === d0 ? e1 : '23:59:00';
  sql(`INSERT INTO doctor_slots (doctor_id,slot_date,start_time,end_time,status) VALUES (${did},'${d0}','${s0}','${e0}','BOOKED')`);
  const sid = sql('SELECT MAX(id) FROM doctor_slots');
  const no = `DC-19990102-${String(Math.floor(Math.random() * 9000) + 1000)}`;
  sql(`INSERT INTO consultations (consult_number,patient_id,doctor_id,slot_id,slot_date,start_time,end_time,patient_name,patient_age,patient_gender,problem_text,consent_at,consent_version,fee,doctor_share,pay_method,amount_paid,status,paid_at) VALUES ('${no}',${pid},${did},${sid},'${d0}','${s0}','${e0}','Ramu',45,'M','बुखार',NOW(),'TPG2020-v1',100,100,'WALLET',100,'CONFIRMED',NOW())`);
  sql("UPDATE settings SET value='1' WHERE \\`key\\` IN ('feature_doctor_enabled','feature_doctor_app_enabled')");
  await new Promise((r) => setTimeout(r, 61000)); // the API reads flags through a 60 s settings cache
  const { browser, page, errors } = await openApp({ media: true });
  const texts = async (p = page) => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  try {
    // the doctor on the website (customer shell: the call layer is there while doctor consultation is on)
    const dc = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'] });
    const dp = await dc.newPage();
    await dp.goto(WEB + '/login');
    await dp.getByLabel(/मोबाइल नंबर|Mobile number/).fill(docPhone);
    await dp.getByRole('button', { name: /OTP भेजें|Send OTP/ }).click();
    await dp.getByLabel('OTP', { exact: true }).fill(otp);
    await dp.getByRole('button', { name: /आगे बढ़ें|Continue/ }).click();
    await dp.waitForTimeout(2500);
    await dp.goto(WEB + '/doctor-panel', { waitUntil: 'load' });
    await dp.waitForTimeout(3000);
    check((await texts(dp)).includes('Ramu'), 'doctor panel on the website');
    sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
    // the patient in the app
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
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1500);
    await page.getByText('मेरे परामर्श', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /Dr Video Rao/ }).first().click();
    await page.waitForTimeout(3000);
    check((await texts()).includes(no), 'consultation screen');
    await page.getByText('वीडियो कॉल शुरू करें', { exact: true }).last().click();
    await dp.getByText(/की वीडियो कॉल/).waitFor({ timeout: 15000 });
    check(true, 'doctor’s website rings: video call');
    await dp.getByRole('button', { name: 'उठाएँ' }).click();
    const appVideo = await page.waitForFunction(() => [...document.querySelectorAll('video[data-testid=rtcview]')].some((v) => v.videoWidth > 0 && !v.muted), null, { timeout: 20000 }).then(() => true, () => false);
    check(appVideo, 'app shows the doctor');
    const webVideo = await dp.waitForFunction(() => { const v = document.querySelector('div[role=dialog] video'); return !!v && v.videoWidth > 0; }, null, { timeout: 20000 }).then(() => true, () => false);
    check(webVideo, 'website shows the patient');
    await shot(page, dir, 'consult-video-app');
    await page.getByText('कॉल काटें', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    check(sql('SELECT status FROM calls ORDER BY id DESC LIMIT 1') === 'ENDED', 'call ended, logged');
    check(errors.filter((e) => !/upgrade-insecure|ERR_SSL/.test(e)).length === 0, 'console 0 ' + errors.slice(0, 2).join(' | '));
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  } finally {
    sql(`UPDATE users SET role='CUSTOMER' WHERE id=${did}; UPDATE doctor_profiles SET is_listed=0 WHERE user_id=${did}; UPDATE consultations SET status='CANCELLED' WHERE consult_number='${no}'`);
    sql("UPDATE settings SET value='0' WHERE \\`key\\` IN ('feature_doctor_enabled','feature_doctor_app_enabled')");
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
