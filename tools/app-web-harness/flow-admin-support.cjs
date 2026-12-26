// App flow (admin): Menu → Customer care → open conversation (name + village, no phone) → reply → it shows. v2 P6a.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE;
const otpFor = () => process.env.FB_TEST_OTP;
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  try {
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1200);
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(2500);
    await page.locator('input:visible').first().fill(process.env.FB_TEST_OTP);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    await page.getByText('Customer care', { exact: true }).first().click();
    await page.waitForTimeout(2500);
    let body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    console.log('→ hub: ' + body.slice(0, 300));
    check(/Customer care/.test(body) && /Test Customer|App Test|User #/.test(body), 'conversation listed');
    check(!/\b\d{10}\b/.test(body), 'no phone number on the hub');
    await page.getByText('Test Customer', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    // owner rule: the answer goes only while the customer is online → first the offline gate, then the customer
    // opens the app (an API ping as the customer) and the reply goes through
    body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    check(/The customer is offline/.test(body), 'offline gate shown');
    const api = process.env.FB_API_LOCAL + '/v1';
    const cph = process.env.FB_CUSTOMER_PHONE;
    await fetch(api + '/auth/otp/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: cph }) });
    const cv = await (await fetch(api + '/auth/otp/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: cph, otp: otpFor(cph) }) })).json();
    await fetch(api + '/presence/ping', { method: 'POST', headers: { authorization: 'Bearer ' + (cv.data?.accessToken || cv.data?.tokens?.accessToken) } });
    await page.getByText('← All', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    await page.getByText(/Test Customer/).first().click();
    await page.waitForTimeout(2000);
    const reply = 'Admin app reply ' + Date.now();
    await page.getByLabel('Reply').fill(reply);
    await page.getByText('Send', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    check(body.includes(reply), 'reply shows in the conversation');
    // C173: customer care on the left, the customer on the right, date and time over the words
    const at = await page.evaluate((r) => { const e = [...document.querySelectorAll('div')].filter((x) => x.innerText?.includes(r) && x.innerText.length < r.length + 80 && getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)').pop(); const b = e.getBoundingClientRect(); return { left: b.left, right: innerWidth - b.right, text: e.innerText }; }, reply);
    check(at.left < at.right, `my reply stands on the left (${Math.round(at.left)} / ${Math.round(at.right)})`);
    check(/^.*\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (AM|PM)[^]*Admin app reply/.test(at.text), 'date and time stand above the words: ' + at.text.split('\n')[0]);
    check(/Take it|Close/.test(body), 'assign / close actions');
    await shot(page, dir, 'admin_support');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  if (errors.length) console.log('errors: ' + errors.join(' | '));
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
