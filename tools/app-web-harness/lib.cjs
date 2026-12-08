// Shared helpers for app-in-browser tests (see README.md).
// Prefer the machine's preinstalled Playwright (PW_MODULE) — its browsers are already on disk.
const { chromium } = require(process.env.PW_MODULE || 'playwright');
const API = 'https://staging-api.fatanpurbazaar.com';
// FB_API_LOCAL=http://127.0.0.1:PORT sends the app's API calls to a local API (sandbox test DB)
// instead of staging — for testing a screen whose endpoint is not deployed yet.
const LOCAL = process.env.FB_API_LOCAL || '';
async function openApp({ width = 360, height = 740, gps } = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'hi-IN' });
  if (gps !== undefined) await ctx.addInitScript((g) => { globalThis.__FB_GPS__ = g; }, gps);
  // The app is a native client: the browser's CORS rules do not apply to it on a phone. Here the
  // harness forwards API calls itself (no Origin header, as from the phone) and allows the reply.
  await ctx.route(`${API}/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const headers = { ...req.headers() };
    delete headers.origin; delete headers.referer;
    try {
      const res = await route.fetch(LOCAL ? { url: req.url().replace(API, LOCAL), headers } : { headers });
      return route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
    } catch (e) { return route.abort(); }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' });
  return { browser, page, errors };
}
const shot = async (page, dir, name) => { await page.screenshot({ path: `${dir}/${name}.png` }); const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); console.log('shot', name, 'h-overflow', o); };

module.exports = { openApp, shot };
