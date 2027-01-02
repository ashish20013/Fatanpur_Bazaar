// App flow (owner): login as the GLOBAL admin → Menu → Records → Changes tab → All activity tab →
// filter by result "Refused" → open details. Checks: no secrets on screen, no horizontal overflow.
// OTP: FB_TEST_OTP (staging) — or FB_OTP_LOG=<path to otp-dev.log> for a local API (FB_API_LOCAL).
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
// The activity check needs one customer profile edit logged today. Make it here (an unchanged
// name, saved through the API) so the flow does not depend on an earlier run. Local API only.
async function customerEdit() {
  const api = process.env.FB_API_LOCAL, cust = process.env.FB_CUSTOMER_PHONE;
  if (!api || !cust) return;
  const post = (path, body, token) => fetch(`${api}/v1${path}`, { method: path === '/users/me' ? 'PATCH' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('/auth/otp/send', { phone: cust });
  const v = await post('/auth/otp/verify', { phone: cust, otp: otpFor(cust), platform: 'ANDROID' });
  const token = v.data?.accessToken;
  const me = await fetch(`${api}/v1/users/me`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  await post('/users/me', { name: me.data?.name || 'Test Customer' }, token);
  // …and one refused write (a customer poking an admin endpoint) for the "Refused" filter
  await post('/admin/sellers', { name: 'x' }, token);
}
(async () => {
  await customerEdit();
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
    await page.locator('input:visible').first().fill(otpFor(phone));
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    step('after login: ' + (await texts()).slice(0, 160));
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    const asStaff = page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true });
    if (await asStaff.count()) { await asStaff.first().click(); await page.waitForTimeout(3000); }
    step('staff home: ' + (await texts()).slice(0, 200));
    // Staff menu → Records
    const menu = page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ })).first();
    if (await menu.count()) { await menu.first().click(); await page.waitForTimeout(1500); }
    await page.getByText(/^(Records|Security \/ activity log|Audit log)$/).first().click();
    await page.waitForTimeout(3000);
    await shot(page, dir, 'records_changes');
    let body = await texts();
    check(body.includes('Changes (before/after)') && body.includes('All activity'), 'owner sees both tabs');
    check(/settings\.update|setting/i.test(body), 'changes list has the settings change');
    // Dates typed on a number pad (no "-" key): 20010101 → 2001-01-01, nothing then; today → rows.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).replace(/-/g, '');
    const dates = page.locator('input:visible');
    await dates.nth(0).fill('20010101');
    await dates.nth(1).fill('20010101');
    check((await dates.nth(0).inputValue()) === '2001-01-01', 'date auto-formats to YYYY-MM-DD');
    await page.getByText('Search', { exact: true }).click();
    await page.waitForTimeout(2000);
    check(/No records match/.test(await texts()), 'old date range → empty');
    await dates.nth(0).fill(today);
    await dates.nth(1).fill(today);
    await page.getByText('Search', { exact: true }).click();
    await page.waitForTimeout(2000);
    check(/in all/.test(await texts()), "today's range → rows");
    await page.getByText('All activity', { exact: true }).click();
    await page.waitForTimeout(2500);
    await shot(page, dir, 'records_activity');
    body = await texts();
    check(/PATCH \/users\/me/.test(body), 'activity shows the customer profile edit');
    check(/Not logged in/.test(body), 'anonymous OTP request shown as not logged in');
    await page.getByText('Refused', { exact: true }).click();
    await page.getByText('Search', { exact: true }).click();
    await page.waitForTimeout(2500);
    body = await texts();
    check(/403/.test(body) && !/PATCH \/users\/me(?!\/)/.test(body), 'Refused filter shows only the 403');
    await page.getByText('Details ▼').first().click();
    await page.waitForTimeout(500);
    await shot(page, dir, 'records_details');
    body = await texts();
    check(/Data sent/.test(body), 'details open with the sent data');
    check(!/9123456780/.test(body), 'no full phone number on screen');
  } catch (e) {
    console.log('FAIL', e.message.split('\n')[0]);
    fail++;
    await shot(page, dir, 'fail');
  }
  console.log('errors:', errors.slice(0, 5));
  console.log(fail ? `RESULT: ${fail} failed` : 'RESULT: all passed');
  await browser.close();
})();
