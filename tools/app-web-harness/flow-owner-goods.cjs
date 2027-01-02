// C311–C314 — the owner in the app: a shop's new item with photo and video in the queue → approve → price, delete; videos to check;
// a medicine corrected and deleted; a shop blocked and started again. Needs a shop (FB_SELLER_ID) and a medical store in the sandbox DB.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const { FB_TEST_OTP: otp, FB_PHONE: phone, FB_API_LOCAL: API } = process.env;
const sql = (q) => execSync('mysql --default-character-set=utf8mb4 -uroot fb_dev -N', { input: q }).toString().trim();
const fresh = () => sql('DELETE FROM otp_requests; DELETE FROM rate_limits;');
const ask = async (path, token, method = 'GET', body) => {
  const form = body instanceof FormData;
  const r = await fetch(`${API}/v1${path}`, { method, headers: { ...(form || !body ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: form ? body : body && JSON.stringify(body) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j.error)}`);
  return j.data;
};
const sign = async (p) => { fresh(); await ask('/auth/otp/send', null, 'POST', { phone: p }); return (await ask('/auth/otp/verify', null, 'POST', { phone: p, otp })).accessToken; };
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const nm = `Harness Lamp ${Date.now() % 1e6}`;
  const [sid, sphone, sname] = sql("SELECT s.id, RIGHT(u.phone,10), COALESCE(s.name_hi,s.name) FROM sellers s JOIN users u ON u.id=s.user_id LEFT JOIN med_stores m ON m.seller_id=s.id WHERE s.status='ACTIVE' AND m.seller_id IS NULL AND s.slug LIKE 'test-%' ORDER BY s.id LIMIT 1").split('\t');
  const st = await sign(sphone);
  const cat = (await ask('/seller/categories', st)).categories.find((c) => c.parentId);
  const it = await ask('/seller/items', st, 'POST', { categoryId: cat.id, name: nm, unit: 'piece', unitValue: 1, price: '90', stockQty: 4 });
  const sharp = require('sharp');
  const pic = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#4a7' } }).jpeg().toBuffer();
  const fd = new FormData(); fd.append('photo', new Blob([pic], { type: 'image/jpeg' }), 'p.jpg');
  await ask(`/service-photos/OFFER/${it.offerId}`, st, 'POST', fd);
  await ask(`/service-videos/OFFER/${it.offerId}`, st, 'PUT', { link: 'https://youtu.be/dQw4w9WgXcQ' });
  const mt = await sign(sql("SELECT RIGHT(u.phone,10) FROM med_stores m JOIN sellers s ON s.id=m.seller_id JOIN users u ON u.id=s.user_id WHERE s.status='ACTIVE' ORDER BY s.slug LIKE 'test-%' DESC LIMIT 1"));
  const mname = `Harnessol ${Date.now() % 1e6}`;
  const store = await ask('/seller/med/items', mt, 'POST', { name: mname, salt: 'Paracetamol 500mg', company: 'Cipla', form: 'TABLET', pack: '10 गोली', price: 18, stockQty: 40, rxRequired: true, expiry: '2029-05', consent: true });
  const med = [String(store.items.find((i) => i.name === mname).id), mname];
  fresh();
  const { browser, page, errors } = await openApp();
  page.on('dialog', (d) => void d.accept());
  const vis = (l) => l.filter({ visible: true });
  const body = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const open = async (path) => { await page.evaluate((p) => globalThis.__fbOpen(p), path); await page.waitForTimeout(3000); };
  const card = (text) => page.getByText(text).first().locator('xpath=ancestor::div[.//*[text()="Approve" or text()="Save price" or text()="Edit or delete" or text()="Save changes" or text()="Block" or text()="Start again"]][1]');
  try {
    await page.waitForTimeout(2000);
    await vis(page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ }))).last().click(); await page.waitForTimeout(1000);
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click(); await page.waitForTimeout(1000);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click(); await page.waitForTimeout(2000);
    await page.locator('input:visible').first().fill(otp);
    await page.getByText('लॉगिन करें', { exact: true }).last().click(); await page.waitForTimeout(3500);
    await page.getByText('स्टाफ़ के रूप में लॉगिन करें', { exact: true }).first().click(); await page.waitForTimeout(3000);

    await open('/admin/sellers');
    const c = card(new RegExp(nm));
    await c.scrollIntoViewIfNeeded(); await shot(page, dir, 'owner-goods-1');
    const txt = await c.innerText();
    check(/New item in/.test(txt) && (await c.locator('img').count()) > 0 && /Watch the video/.test(txt), 'the queue shows it as new, with photo and video');
    await c.getByText('Approve', { exact: true }).click(); await page.waitForTimeout(2500);
    check(sql(`SELECT CONCAT(o.status,p.is_available,(SELECT COUNT(*) FROM product_images x WHERE x.product_id=p.id)) FROM seller_offers o JOIN products p ON p.id=o.product_id WHERE o.id=${it.offerId}`) === 'APPROVED11', 'approved: on sale with its photo');
    // block and start again
    const s = card(new RegExp(`^${sname}$`)).first();
    await s.getByText('Block', { exact: true }).click(); await page.waitForTimeout(500);
    await vis(page.getByLabel('Reason')).first().fill('शिकायत'); await page.getByText('Confirm', { exact: true }).click(); await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM sellers WHERE id=${sid}`) === 'PAUSED' && /Blocked/.test(await body()), 'the shop is blocked');
    await s.getByText('Start again', { exact: true }).click(); await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM sellers WHERE id=${sid}`) === 'ACTIVE', 'and runs again');

    await open('/admin/medical');
    await page.getByText('Medicines', { exact: true }).first().click(); await page.waitForTimeout(2500);
    const m = card(new RegExp(med[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await m.getByText('Edit or delete', { exact: true }).click(); await page.waitForTimeout(500);
    await vis(page.getByLabel('Price', { exact: true })).fill('11.50'); await shot(page, dir, 'owner-goods-2');
    await vis(page.getByText('Save changes', { exact: true })).click(); await page.waitForTimeout(2500);
    check(sql(`SELECT price FROM med_items WHERE id=${med[0]}`) === '11.50', 'a medicine’s price changed by the owner');
    await card(new RegExp(mname)).getByText('Edit or delete', { exact: true }).click(); await page.waitForTimeout(500);
    await vis(page.getByLabel('Reason to delete', { exact: true })).fill('जाँच के लिए था'); await vis(page.getByText('Delete', { exact: true })).last().click(); await page.waitForTimeout(2500);
    check(sql(`SELECT status FROM med_items WHERE id=${med[0]}`) === 'REMOVED' && !(await body()).includes(mname), 'and deleted');

    await open('/admin/feedback');
    await page.getByText('Videos shown', { exact: true }).click(); await page.waitForTimeout(2500);
    check(/Shop’s item/.test(await body()) && /Watch the video/.test(await body()), 'the accepted video can be taken down'); await shot(page, dir, 'owner-goods-3');

    await vis(page.getByRole('tab', { name: /Menu|मेनू/ }).or(page.getByRole('link', { name: /Menu|मेनू/ }))).last().click().catch(() => undefined); await page.waitForTimeout(1000);
    await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' });
  } catch (e) {
    console.log('ERROR', String(e).replace(/\s+/g, ' ').slice(0, 400)); await shot(page, dir, 'owner-goods-err'); fail++;
  }
  check(!errors.filter((e) => !/Failed to load/.test(e)).length, `no page errors ${errors.slice(0, 2).join(' | ')}`);
  const at = await sign(phone);
  await ask(`/admin/products/${it.productId}`, at, 'DELETE');
  check(sql(`SELECT COUNT(*) FROM seller_offers WHERE id=${it.offerId}`) === '0' && sql(`SELECT COUNT(*) FROM service_photos WHERE subject='OFFER' AND subject_id=${it.offerId}`) === '0', 'deleted with its offer and photo');
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERROR', e.message.slice(0, 300)); process.exit(1); });
