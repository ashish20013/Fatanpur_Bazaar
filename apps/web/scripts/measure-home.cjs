#!/usr/bin/env node
/**
 * Home page budget (MASTER §10), measured the way a phone actually loads it.
 *
 * Next 16 no longer prints "First Load JS" after a build, so this is the number we track instead:
 * the gzip bytes of every script and stylesheet the home page really downloads, plus the HTML
 * itself, at 360 px and 1280 px. It also checks the two layout rules that keep breaking quietly —
 * no horizontal scroll and no console errors.
 *
 *   node apps/web/scripts/measure-home.cjs [baseUrl=http://localhost:3001] [path=/]
 *
 * Exit code 1 when a hard budget is crossed, so it can sit in CI next to the tests.
 */
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright');

const BUDGET = {
  htmlGzipKB: { target: 35, hard: 50 },
  jsGzipKB: { target: 150, hard: 160 }, // C66 (owner 11 Dec 12:52): Next 16 framework alone is ~141 KB
  cssGzipKB: { target: 20, hard: 20 },
};

const base = (process.argv[2] || 'http://localhost:3001').replace(/\/$/, '');
const path = process.argv[3] || '/';

async function measure(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, locale: 'hi-IN' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));

  // Bodies are re-compressed here rather than trusting transfer sizes, so the number is the same
  // whether or not the server in front (Next, Nginx) is compressing.
  const bodies = { js: 0, css: 0 };
  const pending = [];
  page.on('response', (res) => {
    const type = res.request().resourceType();
    if (type !== 'script' && type !== 'stylesheet') return;
    pending.push(
      res
        .body()
        .then((b) => {
          bodies[type === 'script' ? 'js' : 'css'] += gzipSync(b, { level: 9 }).length;
        })
        .catch(() => undefined),
    );
  });

  const res = await page.goto(base + path, { waitUntil: 'networkidle' });
  const html = res ? await res.body() : Buffer.alloc(0);
  await Promise.all(pending);
  const hScroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await ctx.close();
  const kb = (n) => Math.round((n / 1024) * 10) / 10;
  return {
    width,
    htmlGzipKB: kb(gzipSync(html, { level: 9 }).length),
    jsGzipKB: kb(bodies.js),
    cssGzipKB: kb(bodies.css),
    horizontalOverflowPx: hScroll,
    consoleErrors: errors,
  };
}

(async () => {
  const browser = await chromium.launch();
  const rows = [];
  for (const w of [360, 1280]) rows.push(await measure(browser, w));
  await browser.close();

  let failed = false;
  for (const r of rows) {
    const notes = [];
    for (const [k, b] of Object.entries(BUDGET)) {
      if (r[k] > b.hard) {
        notes.push(`${k} ${r[k]} > hard ${b.hard}`);
        failed = true;
      } else if (r[k] > b.target) notes.push(`${k} ${r[k]} > target ${b.target}`);
    }
    if (r.horizontalOverflowPx > 0) {
      notes.push(`horizontal scroll ${r.horizontalOverflowPx}px`);
      failed = true;
    }
    r.notes = notes;
  }
  console.log(JSON.stringify({ url: base + path, rows }, null, 2));
  process.exit(failed ? 1 : 0);
})();
