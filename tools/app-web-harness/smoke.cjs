const { openApp, shot } = require('./lib.cjs');
(async () => {
const dir = process.argv[2];
const { browser, page, errors } = await openApp();
await page.waitForTimeout(4000);
await shot(page, dir, 'app_home');
console.log('errors:', errors.slice(0, 6));
await browser.close();
})();
