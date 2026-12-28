// Shared helpers for app-in-browser tests (see README.md).
// Prefer the machine's preinstalled Playwright (PW_MODULE) — its browsers are already on disk.
const { chromium } = require(process.env.PW_MODULE || 'playwright');
const API = 'https://staging-api.fatanpurbazaar.com';
// FB_API_LOCAL=http://127.0.0.1:PORT sends the app's API calls to a local API (sandbox test DB)
// instead of staging — for testing a screen whose endpoint is not deployed yet.
const LOCAL = process.env.FB_API_LOCAL || '';
async function openApp({ width = 360, height = 740, gps, media = false, path = '/' } = {}) {
  // media: fake microphone (call flows) — the browser stands in for react-native-webrtc
  const browser = await chromium.launch(media ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } : {});
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'hi-IN', ...(media ? { permissions: ['microphone', 'camera'] } : {}) });
  if (media) await ctx.addInitScript(() => { const O = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (...a) { const p = new O(...a); window.__pcs.push(p); return p; }; window.RTCPeerConnection.prototype = O.prototype; });
  if (gps !== undefined) await ctx.addInitScript((g) => { globalThis.__FB_GPS__ = g; }, gps);
  // The app's socket (websocket only, like on the phone) goes to the same local API as the forwarded HTTP calls.
  if (LOCAL) await ctx.addInitScript(([api, local]) => {
    const W = window.WebSocket;
    const to = (u) => String(u).replace(api.replace(/^http/, 'ws'), local.replace(/^http/, 'ws'));
    function LocalWS(u, p) { return p === undefined ? new W(to(u)) : new W(to(u), p); }
    LocalWS.prototype = W.prototype;
    Object.assign(LocalWS, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
    window.WebSocket = LocalWS;
  }, [API, LOCAL]);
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
  // FB_GOOGLE=1: the app as built with a Google Maps key (C249)
  await page.goto('http://127.0.0.1:5174' + path + (process.env.FB_GOOGLE ? '?google' : ''), { waitUntil: 'networkidle' });
  return { browser, page, errors };
}
const shot = async (page, dir, name) => { await page.screenshot({ path: `${dir}/${name}.png` }); const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); console.log('shot', name, 'h-overflow', o); };

module.exports = { openApp, shot };
