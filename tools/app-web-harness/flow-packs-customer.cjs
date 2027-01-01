// App flow (customer): Search → a product with packs → chip → buy that pack → cart shows it;
// then a product whose buying is off → "पूछताछ करें" → form → sent. v2 P3b (A36, MASTER §6).
// FB_PRODUCT_Q = a product with packs, FB_OFF_Q = a product with buying off.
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
    const asCustomer = page.getByText(/ग्राहक के रूप में/);
    if (await asCustomer.count()) { await asCustomer.first().click(); await page.waitForTimeout(2500); }
    const search = async (q) => {
      for (let i = 0; i < 3 && !(await page.getByRole('tab', { name: /होम|Home/ }).isVisible().catch(() => false)); i++) {
        await page.locator('[aria-label="Back"]:visible, [aria-label="पीछे"]:visible').first().click().catch(() => page.goBack());
        await page.waitForTimeout(1200);
      }
      await page.getByRole('tab', { name: /होम|Home/ }).or(page.getByRole('link', { name: /होम|Home/ })).first().click().catch(() => {});
      await page.waitForTimeout(1500);
      await page.getByTestId('header-search').filter({ visible: true }).fill(q);
      await page.waitForTimeout(1500);
      await page.getByTestId('search-all').filter({ visible: true }).click();
      await page.waitForTimeout(2500);
    };
    await search(process.env.FB_PRODUCT_Q || 'आलू');
    check(!/\d विकल्प/.test(await texts()) && /₹\s?25\+/.test(await texts()), 'search tile: "खरीदें" and "₹25+"');
    // C225 — "buy" on a card with several packs asks which one; nothing is chosen for him
    const tile = page.getByText(/^₹\s?25\+$/).filter({ visible: true }).first().locator('xpath=ancestor::*[.//*[text()="खरीदें"]][1]');
    await tile.getByText('खरीदें', { exact: true }).first().click();
    await page.waitForTimeout(1800);
    check(/कौन सा लेंगे/.test(await texts()) && /नीचे से एक चुनें/.test(await texts()), 'buy asks which pack, none chosen');
    await shot(page, dir, 'pack_ask');
    await page.getByLabel('बंद करें', { exact: true }).last().click();
    await page.waitForTimeout(800);
    await page.getByText('आलू', { exact: true }).filter({ visible: true }).first().click();
    await page.waitForTimeout(2500);
    const chips = page.getByRole('radio');
    check((await chips.count()) >= 2, `pack chips on the product (${await chips.count()})`);
    check(/से शुरू/.test(await texts()), 'product: price reads "from" until a pack is chosen');
    const chosen = await chips.nth(1).innerText();
    await chips.nth(1).click();
    await page.waitForTimeout(500);
    check(/₹\s?115/.test(await texts()), 'second pack price shown');
    await shot(page, dir, 'pack_chip');
    await page.locator(':text-is("खरीदें"):visible').first().click();
    await page.waitForTimeout(2500);
    await shot(page, dir, 'pack_product');
    // stack screens hide the tab bar: back to the tabs first (Product → Search → Home)
    for (let i = 0; i < 3 && !(await page.getByRole('tab', { name: /कार्ट|Cart/ }).isVisible().catch(() => false)); i++) {
      await page.locator('[aria-label="Back"]:visible, [aria-label="पीछे"]:visible').first().click().catch(() => page.goBack());
      await page.waitForTimeout(1200);
    }
    await page.getByRole('tab', { name: /कार्ट|थैला|Cart/ }).or(page.getByRole('link', { name: /कार्ट|थैला|Cart/ })).first().click();
    await page.waitForTimeout(2500);
    check(/5 किलो/.test(await texts()), 'cart line is the 5 किलो pack');
    // C307 — the pack's own name is in the cart, so two packs of one size are never mixed up
    const own = (chosen.split('\n')[0] || '').trim();
    check(own !== '' && (await texts()).includes(own), `cart says "${own}"`);
    await shot(page, dir, 'pack_cart');
    await search(process.env.FB_OFF_Q || 'प्याज');
    check(/पूछताछ करें/.test(await texts()), 'buying-off product says "पूछताछ करें"');
    await page.locator(':text-is("पूछताछ करें"):visible').first().click();
    await page.waitForTimeout(2000);
    await page.locator(':text-is("भेजें"):visible').first().click();
    await page.waitForTimeout(2500);
    check(/पूछताछ मिल गई/.test(await texts()), 'enquiry sent');
    await shot(page, dir, 'enquiry');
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
