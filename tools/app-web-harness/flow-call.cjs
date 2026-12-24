// App flow (customer, v2 P6b): app → मदद / चैट → "कॉल करें" → customer care on the WEBSITE gets the ring → answers →
// WebRTC connects both ways (app's call layer + shared call kit) → the server cuts it at call_max_seconds.
const { readFileSync } = require('node:fs');
const { openApp } = require('./lib.cjs');
const step = (m) => console.log('→', m);
const phone = process.env.FB_PHONE;
const otpFor = (p) => {
  if (process.env.FB_TEST_OTP) return process.env.FB_TEST_OTP;
  const lines = readFileSync(process.env.FB_OTP_LOG, 'utf8').trim().split('\n').reverse();
  return lines.map((l) => l.split(' ')).find((x) => (x[1] || '').endsWith(p))[2];
};
const WEB = process.env.FB_WEB || 'http://127.0.0.1:3001';
(async () => {
  const { browser, page, errors } = await openApp({ media: true });
  page.on('request', (r) => { if (r.url().includes('/calls/')) console.log('[app req]', r.method(), r.url().replace(/.*\/v1/, ''), (r.postData() || '').slice(0, 60)); });
  page.on('console', (m) => { if (/call|socket|error|webrtc/i.test(m.text())) console.log('[app]', m.type(), m.text().slice(0, 200)); });
  page.on('websocket', (ws) => ws.on('framereceived', (f) => { const t = String(f.payload); if (t.includes('call.')) console.log('[app ws]', t.slice(0, 160)); }));
  const texts = async (pg = page) => (await pg.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  try {
    // customer care: website, staff shell (its call layer rings)
    const sc = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
    await sc.addInitScript(() => { const O = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (...a) { const p = new O(...a); window.__pcs.push(p); return p; }; window.RTCPeerConnection.prototype = O.prototype; });
    const sp = await sc.newPage();
    sp.on('websocket', (ws) => ws.on('framereceived', (f) => { const t = String(f.payload); if (t.includes('call.')) console.log('[web ws]', t.slice(0, 120)); }));
    sp.on('request', (r) => { if (r.url().includes('/calls/')) console.log('[web req]', r.method(), r.url().replace(/.*\/v1/, ''), (r.postData() || '').slice(0, 60)); });
    const adm = process.env.FB_ADMIN_PHONE;
    await sp.goto(WEB + '/login');
    await sp.getByLabel(/मोबाइल नंबर|Mobile number/).fill(adm);
    await sp.getByRole('button', { name: /OTP भेजें|Send OTP/ }).click();
    await sp.getByLabel('OTP', { exact: true }).fill(otpFor(adm));
    await sp.getByRole('button', { name: /आगे बढ़ें|Continue/ }).click();
    const st = sp.getByRole('button', { name: /स्टाफ़ के रूप में|as staff/i });
    await st.waitFor({ timeout: 10000 }).then(() => st.click()).catch(() => {});
    await sp.waitForTimeout(2500);
    await sp.goto(WEB + '/admin/support', { waitUntil: 'load' });
    await sp.waitForTimeout(3000);
    step('customer care on the website: ' + (await texts(sp)).slice(0, 80));

    // customer: the app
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
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    await page.getByText('प्रोफ़ाइल', { exact: true }).last().click();
    await page.waitForTimeout(2000);
    await page.getByText('मेरी बातचीत', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    await page.getByText('कस्टमर केयर से बात करें →', { exact: true }).first().click();
    await page.waitForTimeout(3000);
    const callBtn = page.getByText('कॉल करें', { exact: true });
    check(await callBtn.count() > 0, 'app chat shows "कॉल करें" (customer care online)');
    await callBtn.first().click();
    await page.waitForTimeout(2000);
    let body = await texts();
    check(/कस्टमर केयर को कॉल हो रही है/.test(body) && /\d+ (मिनट|सेकंड)/.test(body), 'app: calling bar with the limit');
    const answer = sp.getByRole('button', { name: 'Answer' });
    await answer.waitFor({ timeout: 10000 });
    check(true, 'website customer care: ring arrives');
    sp.on('websocket', (ws) => ws.on('framereceived', (f) => { const t = String(f.payload); if (t.includes('call.')) console.log('[web ws]', t.slice(0, 120)); }));
    await answer.click();
    await page.waitForTimeout(6000);
    const appPc = await page.evaluate(() => window.__pcs.map((p) => p.connectionState));
    const webPc = await sp.evaluate(() => window.__pcs.map((p) => p.connectionState));
    check(appPc.includes('connected'), `app WebRTC connected (${appPc})`);
    check(webPc.includes('connected'), `website WebRTC connected (${webPc})`);
    body = await texts();
    check(/बाकी/.test(body) && /कॉल काटें/.test(body), 'app: live bar with countdown + hang up');
    await page.screenshot({ path: (process.argv[2] || '/tmp') + '/app-call-live.png' });
    // C173: no two calls of "connected" are the same as sound — count what the app really hears
    const heard = await page.evaluate(async () => { const pc = window.__pcs.at(-1); /* the phone's WebRTC plays by itself, a browser only through an element */ const el = new Audio(); el.srcObject = new MediaStream(pc.getReceivers().map((r) => r.track)); await el.play(); const g = async () => { let o; (await pc.getStats()).forEach((x) => { if (x.type === 'inbound-rtp') o = [x.packetsReceived, x.totalAudioEnergy]; }); return o; }; const a = await g(); await new Promise((r) => setTimeout(r, 2000)); const b = await g(); return [b[0] - a[0], b[1] - a[1]]; });
    check(heard[0] > 60 && heard[1] > 0, `app hears the website (${heard[0]} packets in 2 s)`);
    check(/बात हो रही है/.test(body), 'app says "बात हो रही है"');
    // mute works on the app side
    await page.getByText('आवाज़ बंद', { exact: true }).first().click();
    check(await page.getByText('आवाज़ चालू', { exact: true }).count() > 0, 'app: mute toggles');
    const maxSec = Number(process.env.FB_CALL_MAX || 30);
    await page.waitForTimeout((maxSec - 8) * 1000 + 3000);
    body = await texts();
    check(/समय पूरा — कॉल अपने आप कट गई/.test(body), 'app: the server cut the call at the limit');
    check(/Time is up/.test(await texts(sp)), 'website: same cut');
    check(!/\b[6-9]\d{9}\b/.test(await texts()), 'no phone number on the app screen');
    check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''));
  } catch (e) {
    console.log('ERROR', e.message); fail++;
  }
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
