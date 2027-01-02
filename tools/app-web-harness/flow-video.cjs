// App flow (guest customer): product with a shop video → "▶ … का वीडियो देखें" opens YouTube only on tap. v2 P3c.
// The product is one whose approved shop offer has the video dQw4w9WgXcQ.
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();
const dir = process.argv[2];
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const yt = [];
  page.on('request', (r) => { if (/youtube/.test(r.url())) yt.push(r.url()); });
  try {
    await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
    await page.reload();
    await page.waitForTimeout(3000);
    // FB_PRODUCT_LINK = /product/<slug>; the search itself has its own flow
    await page.evaluate((l) => globalThis.__fbOpen(l), process.env.FB_PRODUCT_LINK || `/product/${sql("SELECT p.slug FROM products p JOIN seller_offers o ON o.product_id=p.id JOIN sellers s ON s.id=o.seller_id WHERE o.status='APPROVED' AND s.status='ACTIVE' AND p.is_available=1 AND o.video_url LIKE '%dQw4w9WgXcQ%' ORDER BY o.id DESC LIMIT 1")}`);
    await page.waitForTimeout(2500);
    const body = await texts();
    check(/का वीडियो देखें/.test(body), 'product shows the shop video button');
    check(yt.length === 0, `nothing from YouTube before the tap (${yt.length})`);
    await shot(page, dir, 'video');
    await page.locator(':text-matches("का वीडियो देखें"):visible').first().click();
    await page.waitForTimeout(1000);
    const opened = await page.evaluate(() => window.__opened || []);
    check(opened.some((u) => u === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), `tap opens YouTube (${opened.join(',')})`);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(ov <= 0, `no horizontal overflow (${ov})`);
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  check(errors.length === 0, `no page errors (${errors.length})`);
  await browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
