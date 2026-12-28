// App flow (customer, v2 P11c, A45): "सुनें" on home → switch on "speak by itself" → cart and checkout speak on their own → "बोलकर ऑर्डर करें":
// no, unclear twice, no voice, price changed while listening → never an order; "हाँ" → exactly one cash order, and the order screen says so. Sandbox only.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_PHONE: phone, FB_ADMIN_PHONE: adm, FB_TEST_OTP: otp } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const API = 'http://127.0.0.1:3100/v1';
const j = async (path, { token, body, method } = {}) => (await fetch(API + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  await j('/auth/otp/send', { body: { phone: adm } });
  const at = (await j('/auth/otp/verify', { body: { phone: adm, otp } })).data.accessToken;
  await j('/admin/settings', { token: at, method: 'PUT', body: { changes: { feature_voice_guide_enabled: '1', voice_order_enabled: '1' }, confirm: true } });
  const cid = sql(`SELECT id FROM users WHERE phone LIKE '%${phone}'`);
  const item = sql("SELECT id FROM products WHERE slug='aloo-potato'");
  const price = sql(`SELECT price FROM products WHERE id=${item}`);
  sql(`DELETE ci FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=${cid}; DELETE FROM otp_requests; DELETE FROM rate_limits`);
  await j('/auth/otp/send', { body: { phone } });
  const ct = (await j('/auth/otp/verify', { body: { phone, otp } })).data.accessToken;
  await j('/cart/items', { token: ct, body: { productId: Number(item), quantity: 3 } });
  sql('DELETE FROM otp_requests; DELETE FROM rate_limits');
  const wallet = sql(`SELECT balance FROM wallets WHERE user_id=${cid}`);
  sql(`UPDATE wallets SET balance=500 WHERE user_id=${cid}`); // first with a full wallet: the cash total is 0 whatever the price
  const orders = () => Number(sql(`SELECT COUNT(*) FROM orders WHERE customer_id=${cid}`));
  const { browser, page, errors } = await openApp();
  const said = () => page.evaluate(() => globalThis.__FB_SAID__ ?? []);
  const vis = (t, ms = 8000) => page.getByText(t, typeof t === 'string' ? { exact: true } : undefined).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const hear = (s) => page.evaluate((x) => { globalThis.__FB_SPEECH__ = x; }, s);
  try {
    // C184 took the button off the home page: the login screen is the first one that has it
    await page.waitForTimeout(2500);
    const account = () => page.getByRole('tab', { name: /प्रोफ़ाइल|प्रोफ़ाइल|Profile/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल|प्रोफ़ाइल|Profile/ })).first().click();
    const toLogin = () => page.getByText('लॉगिन करें', { exact: true }).filter({ visible: true }).last().click();
    await account(); await page.waitForTimeout(1000); await toLogin();
    const listen = page.getByText('सुनें', { exact: true }).filter({ visible: true }).first();
    await listen.waitFor({ timeout: 15000 });
    await page.waitForTimeout(900);
    check((await said()).length === 0, 'nobody asked: it stays silent');
    await listen.click();
    await page.waitForTimeout(600);
    check(/10 अंक का मोबाइल नंबर/.test((await said())[0] ?? ''), 'सुनें → speaks what to do');
    await page.evaluate(() => { globalThis.__FB_VOICE__ = 'NONE'; });
    await listen.click();
    check(await vis(/हिंदी आवाज़ नहीं मिली/), 'phone without a Hindi voice: told how to switch it on');
    await page.evaluate(() => { globalThis.__FB_VOICE__ = undefined; });
    await page.getByLabel('हर पेज पर अपने-आप बोलें').filter({ visible: true }).first().click();
    await page.goBack(); await page.waitForTimeout(800); await account();
    check(await vis('हर पेज पर फ़ोन बोलकर बताएगा कि अब क्या करना है।'), 'switch is in the account tab for a guest too');
    await toLogin();
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(1200);
    check((await said()).some((s) => /10 अंक का मोबाइल नंबर/.test(s)), 'login screen speaks by itself');
    await page.locator('input:not([type=checkbox]):visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    check((await said()).some((s) => /किसी को न बताएं/.test(s)), 'code screen speaks, and warns not to share the code');
    await page.locator('input:not([type=checkbox]):visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).filter({ visible: true }).last().click();
    await page.waitForTimeout(4000);
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(1500); }
    await page.getByRole('tab', { name: /कार्ट|Cart/ }).or(page.getByRole('link', { name: /कार्ट|Cart/ })).first().click();
    await page.waitForTimeout(2500);
    check((await said()).some((s) => /आपके कार्ट में 1 सामान/.test(s)), 'cart speaks count and amount');
    await page.getByText(/आगे बढ़ें|ऑर्डर करें|चेकआउट/).filter({ visible: true }).last().click();
    await page.waitForTimeout(3500);
    const vo = page.getByText('🎤 बोलकर ऑर्डर करें', { exact: true }).filter({ visible: true }).first();
    const before = orders();
    await page.getByText(/नकद|कैश ऑन/).filter({ visible: true }).first().click(); // C226: online comes first, a spoken order is for cash
    await page.waitForTimeout(2500);
    check(/^\d+ रुपये.* वॉलेट से कटेंगे, नकद कुछ नहीं देना।.*बोलकर ऑर्डर करें/.test((await said()).at(-1) ?? ''), 'checkout speaks the total and how to order');
    await hear('नहीं');
    await vo.click();
    check(await vis('ठीक है, ऑर्डर नहीं किया।'), '"नहीं" → nothing ordered');
    check(/सामान\। \d+ रुपये.*वॉलेट से कटेंगे.*हाँ बोलें\। रोकना हो तो नहीं बोलें\।$/.test((await said()).find((s) => /ऑर्डर पक्का करना/.test(s)) ?? ''), 'the question holds the count and the wallet money');
    await hear('आलू टमाटर');
    await vo.click();
    check(await vis('जवाब समझ नहीं आया। ऑर्डर नहीं किया। नीचे का बटन दबाकर ऑर्डर कर सकते हैं।'), 'unclear twice → stops, points to the button');
    await hear({ code: 'DENIED' });
    await vo.click();
    check(await vis(/माइक की अनुमति नहीं मिली/), 'mic refused → told');
    await hear('हाँ');
    await page.evaluate(() => { globalThis.__FB_VOICE__ = 'NONE'; });
    await vo.click();
    check(await vis(/हिंदी आवाज़ नहीं मिली/), 'could not read the order out → does not listen, no order');
    await page.evaluate(() => { globalThis.__FB_VOICE__ = undefined; });
    await vo.click();
    await page.getByText('रहने दें', { exact: true }).click();
    await page.waitForTimeout(1500);
    check(orders() === before, `left while listening → still no order (${orders() - before})`);
    sql(`UPDATE products SET price=price+7 WHERE id=${item}`);
    await vo.click();
    check(await vis(/कुल रकम बदल गई है/, 10000), 'price changed after the amount was spoken (wallet pays) → refused');
    sql(`UPDATE products SET price=${price} WHERE id=${item}`);
    check(orders() === before, 'and no order was made');
    sql(`UPDATE wallets SET balance=0 WHERE user_id=${cid}`);
    await page.goBack().catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.getByText(/आगे बढ़ें|ऑर्डर करें|चेकआउट/).filter({ visible: true }).last().click();
    await page.waitForTimeout(3000);
    await page.getByText(/नकद|कैश ऑन/).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    await hear('हाँ जी ऑर्डर कर दो');
    await vo.click();
    await page.getByText('अब बोलिए: हाँ या नहीं', { exact: true }).waitFor({ timeout: 5000 });
    await shot(page, dir, 'voice-ask');
    await page.waitForTimeout(5000);
    check(orders() === before + 1, `"हाँ" → exactly one order (${orders() - before})`);
    check(sql(`SELECT payment_method FROM orders WHERE customer_id=${cid} ORDER BY id DESC LIMIT 1`) === 'COD', 'cash order');
    check((await said()).some((s) => /^आपका ऑर्डर हो गया। .*कुल \d+ रुपये.*, सामान मिलने पर नकद देने हैं।$/.test(s)), 'order screen says it is placed');
    await shot(page, dir, 'voice-placed');
    const odd = errors.filter((e) => !/status of 422/.test(e)); // the refused order above is meant to answer 422
    check(odd.length === 0, `no page errors ${odd.slice(0, 2).join(' | ')}`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300), (await page.locator('body').innerText()).slice(-400));
    await page.screenshot({ path: `${dir}/voice-error.png` });
    fail++;
  } finally {
    sql(`UPDATE products SET price=${price} WHERE id=${item}; UPDATE wallets SET balance=${wallet} WHERE user_id=${cid}`);
    await browser.close();
    console.log(fail ? `FAIL ${fail}` : 'PASS');
  }
})();
