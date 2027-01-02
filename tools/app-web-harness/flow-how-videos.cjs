// App flow (C284): the owner's videos under "How to order". Needs video 1 set in the local settings (id demoVideo01).
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const a = await openApp({ width: 360 });
  const p = a.page;
  try {
    await p.waitForTimeout(4000);
    const title = p.getByText('वीडियो में देखें', { exact: true });
    for (let i = 0; i < 40 && !(await title.isVisible().catch(() => false)); i++) { await p.mouse.move(180, 500); await p.mouse.wheel(0, 1500); await p.waitForTimeout(350); }
    await title.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
    check(await title.isVisible(), 'the videos are under "How to order"');
    check((await p.locator('[data-webview]').count()) === 0, 'no player before a tap');
    await shot(p, dir, 'videos-before');
    const plays = p.getByRole('button', { name: /^चलाएँ/ });
    check((await plays.count()) === 3, 'three videos');
    await plays.first().click(); await p.waitForTimeout(600);
    const player = p.locator('[data-webview]');
    check((await player.count()) === 1 && (await player.getAttribute('data-webview')).startsWith('https://www.youtube-nocookie.com/embed/demoVideo01'), 'it plays on the same screen');
    await shot(p, dir, 'videos-playing');
    await plays.first().click(); await p.waitForTimeout(600);
    check((await player.count()) === 1, 'starting another stops the first');
    check((await p.getByText(/YouTube पर देखें/).count()) === 3, 'each can be opened in YouTube');
  } catch (e) { fail++; await shot(p, dir, 'videos-err'); console.log('ERROR', String(e).split('\n').slice(0, 3).join(' | ')); }
  if (a.errors.length) { fail++; console.log('  ✗ page errors', a.errors.slice(0, 2).join(' ')); }
  await a.browser.close();
  console.log(fail ? `FAIL ${fail}` : 'PASS');
})();
