// App flow (C223): the shop header is one line at 320 and 360 px, in both languages; village, search and language each do their job.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  for (const width of [320, 360]) {
    const a = await openApp({ width });
    const p = a.page;
    const vis = (l) => l.filter({ visible: true }).first();
    try {
      await p.waitForTimeout(4000);
      const name = vis(p.getByText('फतनपुर बाज़ार', { exact: true }));
      const word = vis(p.getByText('खोजें', { exact: true }));
      const [n, w, en] = [await name.boundingBox(), await word.boundingBox(), await vis(p.getByLabel('English', { exact: true })).boundingBox()];
      check(n && w && en && Math.abs(w.y + w.height / 2 - (en.y + en.height / 2)) < 4 && n.y < w.y + w.height, `${width}: one line`);
      check(w.x > n.x + n.width - 1 && w.x + w.width <= en.x, `${width}: nothing touches`);
      check((await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${width}: fits`);
      await shot(p, dir, `header-${width}-hi`);
      await vis(p.getByLabel('English', { exact: true })).click();
      check(await vis(p.getByText('Search', { exact: true })).waitFor({ timeout: 8000 }).then(() => true, () => false), `${width}: English`);
      const [cut, room] = await vis(p.getByText('Search', { exact: true })).evaluate((e) => [e.scrollWidth, e.clientWidth]);
      check(cut <= room, `${width}: "Search" is whole`);
      await p.waitForTimeout(800); await shot(p, dir, `header-${width}-en`);
      await vis(p.getByText(/Choose your address/)).click();
      check(await vis(p.getByText(/Delivery in/i)).waitFor({ timeout: 8000 }).then(() => true, () => false), `${width}: delivery time in the village list`);
      await p.waitForTimeout(800); await shot(p, dir, `header-${width}-village`);
      await vis(p.getByLabel('Close', { exact: true })).click(); await p.waitForTimeout(800);
      await vis(p.getByText('Search', { exact: true })).click(); await p.waitForTimeout(1500);
      check((await p.locator('input:visible').count()) > 0, `${width}: search opens`);
      await shot(p, dir, `header-${width}-search`);
    } catch (e) { fail++; await shot(p, dir, 'header-err'); console.log('ERROR', String(e).split('\n').slice(0, 3).join(' | ')); }
    if (a.errors.length) { fail++; console.log('  ✗ page errors', a.errors.slice(0, 2).join(' ')); }
    await a.browser.close();
  }
  console.log(fail ? `FAIL ${fail}` : 'PASS');
})();
