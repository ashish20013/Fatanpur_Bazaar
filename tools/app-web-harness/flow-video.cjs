// App flow (guest customer): product with a shop video → "▶ … का वीडियो देखें" opens YouTube only on tap. v2 P3c.
// FB_PRODUCT_Q = name of a product whose approved shop offer has a YouTube link.
const { openApp, shot } = require('./lib.cjs');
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
    await page.locator('[role="search"]').first().click();
    await page.waitForTimeout(1200);
    const q = process.env.FB_PRODUCT_Q || 'Product';
    await page.locator('input[placeholder^="क्या ढूंढ रहे हैं"]').fill(q);
    await page.waitForTimeout(2500);
    await page.locator(`:text-is("${q}"):visible`).first().click();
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
