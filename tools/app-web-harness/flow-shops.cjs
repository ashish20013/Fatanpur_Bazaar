// App flow (guest): home → dukan patti chip → Shop screen at that shop's price; testimonials + social at the end. v2 P3d.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  try {
    await page.waitForTimeout(3500);
    for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(300); }
    await page.waitForTimeout(1200);
    let body = await texts();
    check(/हमारी दुकानें/.test(body), 'home shows the shop strip');
    check(/ग्राहकों की बातें/.test(body) && /सब्ज़ी ताज़ी थी/.test(body), 'home shows testimonials');
    check(/हमसे जुड़ें/.test(body) && /Facebook/.test(body), 'home shows social link');
    check(!/किमी/.test(body), 'no km shown to the customer');
    await shot(page, dir, 'home-band');
    // a moving chip cannot be clicked reliably by a test; "reduce motion" makes the strip stand still
    // (and checks that path too) — a real finger stops the moving strip itself
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await page.waitForTimeout(3500);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(300); }
    await page.waitForTimeout(1000);
    await page.locator(':text-is("गुप्ता जनरल स्टोर"):visible').first().click();
    await page.waitForTimeout(3000);
    body = await texts();
    check(/गुप्ता जनरल स्टोर/.test(body) && /₹\s?49/.test(body), `shop screen with its price (${body.slice(0, 120)})`);
    check(/इसी दुकान के दाम/.test(body), 'shop note shown');
    await shot(page, dir, 'shop');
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
