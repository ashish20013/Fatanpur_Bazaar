// C308 — the "log in with email" button: shown, invisible (same place, still works), absent. Sandbox only (writes settings).
const { execSync } = require('node:child_process');
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const sql = (q) => execSync('mysql -uroot fb_dev -N', { input: q }).toString().trim();
const set = (on, show, invisible) => sql(`UPDATE settings SET value='${on}' WHERE \`key\`='feature_mail_login_enabled'; UPDATE settings SET value='${show}' WHERE \`key\`='mail_login_button_show'; UPDATE settings SET value='${invisible}' WHERE \`key\`='mail_login_button_invisible';`);

(async () => {
  let fail = 0;
  const check = (ok, m) => { console.log(ok ? '  ✓' : '  ✗', m); if (!ok) fail++; };
  const visit = async (on, show, invisible, look) => {
    set(on, show, invisible);
    await new Promise((r) => setTimeout(r, 61000)); // the API keeps settings for a minute
    const { browser, page, errors } = await openApp();
    const vis = (l) => l.filter({ visible: true });
    await page.waitForTimeout(1500);
    await vis(page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ }))).last().click();
    await page.waitForTimeout(1200);
    await vis(page.getByText('लॉगिन करें', { exact: true })).last().click();
    await page.waitForTimeout(1000);
    const word = page.getByText('ईमेल से लॉगिन करें', { exact: true }).last();
    const at = (await word.count()) ? { ...(await word.boundingBox()), opacity: await word.evaluate((e) => getComputedStyle(e).opacity) } : null;
    await look(page, at);
    check(errors.length === 0, `no page errors (${errors.length})`);
    await browser.close();
  };
  let shown;
  try {
    await visit(1, 1, 0, async (_p, at) => { shown = at; check(at?.opacity === '1', 'shown'); });
    await visit(1, 1, 1, async (p, at) => {
      check(at?.opacity === '0' && at.x === shown.x && at.y === shown.y, 'invisible, in the same place');
      await shot(p, dir, 'login-invisible');
      await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await p.waitForTimeout(600);
      check(await p.getByPlaceholder('naam@gmail.com').isVisible(), 'a tap there opens the email login');
      check((await p.getByText('मोबाइल नंबर से लॉगिन करें', { exact: true }).last().evaluate((e) => getComputedStyle(e).opacity)) === '1', 'the way back is visible');
      await shot(p, dir, 'login-invisible-tapped');
    });
    await visit(1, 0, 1, async (_p, at) => check(at === null, 'switched off: no button, whatever the invisible switch says'));
  } catch (e) {
    console.log('ERROR', String(e).slice(0, 300));
    fail++;
  }
  set(0, 1, 0);
  console.log(fail ? `FAIL ${fail}` : 'PASS');
  process.exit(fail ? 1 : 0);
})();
