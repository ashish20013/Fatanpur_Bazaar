// App flow (customer): login → प्रोफ़ाइल → "मदद / चैट" → write to customer care → own line shows; an answer
// from customer care (sent through the API as admin) arrives on the same screen. v2 P6a.
const { readFileSync } = require('node:fs');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const step = (m) => console.log('→', m);
const otpFor = (p) => {
  if (process.env.FB_TEST_OTP) return process.env.FB_TEST_OTP;
  const lines = readFileSync(process.env.FB_OTP_LOG, 'utf8').trim().split('\n').reverse();
  const hit = lines.map((l) => l.split(' ')).find((x) => (x[1] || '').endsWith(p));
  if (!hit) throw new Error('no OTP in log');
  return hit[2];
};
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  try {
    await page.waitForTimeout(2500);
    // C232 — before any login: the round button, a name, a message; the answer comes to the same screen
    const care = () => page.getByRole('button', { name: 'कस्टमर केयर से बात करें' }).last();
    check(await care().isVisible(), 'care button on the home screen, signed out');
    await shot(page, dir, 'help_fab');
    await care().click();
    await page.waitForTimeout(1500);
    const asked = 'क्या सुवंसा में सब्ज़ी आ जाएगी? ' + Date.now();
    await page.getByLabel('अपनी बात लिखें…').fill(asked);
    await page.getByText('भेजें', { exact: true }).last().click();
    await page.waitForTimeout(600);
    check(/पहले अपना नाम लिखें/.test(await texts()), 'a name is asked first');
    await page.getByLabel('आपका नाम').fill('रामकली');
    await page.getByText('भेजें', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    check((await texts()).includes(asked), 'visitor: message sent');
    await shot(page, dir, 'help_guest');
    await page.goBack();
    await page.waitForTimeout(1200);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(otpFor(phone));
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    step('after login: ' + (await texts()).slice(0, 160));
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    const api = process.env.FB_API_LOCAL + '/v1';
    const adm = process.env.FB_ADMIN_PHONE;
    await fetch(api + '/auth/otp/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: adm }) });
    const v = await (await fetch(api + '/auth/otp/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: adm, otp: otpFor(adm) }) })).json();
    const tok = v.data?.accessToken || v.data?.tokens?.accessToken;
    const ping = () => fetch(api + '/presence/ping', { method: 'POST', headers: { authorization: 'Bearer ' + tok } });
    await ping(); // customer care has the dashboard open
    await page.getByText('प्रोफ़ाइल', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    await page.getByText('मेरी बातचीत', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    check(!/कस्टमर केयर से बात करें →/.test(await texts()), 'my chats: no second door to customer care');
    await page.goBack();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'कस्टमर केयर से बात करें' }).first().click();
    await page.waitForTimeout(2500);
    let body = await texts();
    check(body.includes(asked), 'what he wrote before the login is in his account now');
    check(/किसी का फ़ोन नंबर नहीं दिखता/.test(body), 'chat screen (no numbers line)');
    check(/ऑनलाइन/.test(body), 'customer care shows online');
    const line = 'harness: aloo kharab nikla ' + Date.now();
    await page.getByLabel('अपनी बात लिखें…').fill(line);
    await page.getByText('भेजें', { exact: true }).last().click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(body.includes(line), 'own message shows');
    check(await page.getByLabel('भेजा').count() > 0 || await page.getByLabel('पहुँच गया').count() > 0, 'tick on own message');
    // customer care answers (admin token straight from the API); opening the thread = read → blue ticks
    const threads = await (await fetch(api + '/admin/support/threads?status=OPEN', { headers: { authorization: 'Bearer ' + tok } })).json();
    const tid = threads.data?.[0]?.id;
    const answer = 'Ji, badal denge ' + Date.now();
    await fetch(api + `/admin/support/threads/${tid}`, { headers: { authorization: 'Bearer ' + tok } });
    await fetch(api + `/admin/support/threads/${tid}/messages`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify({ body: answer }) });
    await page.waitForTimeout(17000); // socket or the 15 s poll
    body = await texts();
    check(body.includes(answer), 'customer care answer arrives on the screen');
    check(!/Test Admin/.test(body), 'no staff details');
    check(/आज/.test(body), 'day above the messages');
    check(await page.getByLabel('पढ़ लिया').count() > 0, 'blue ticks: customer care read it');
    await shot(page, dir, 'help_chat');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(overflow <= 0, `no horizontal overflow (${overflow})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) step('errors: ' + errors.join(' | '));
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
