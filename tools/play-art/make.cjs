// node tools/play-art/make.cjs → docs/play/icon-512.png (same mark as the launcher) and docs/play/feature-1024x500.png
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '../..');
const b64 = (p, t) => `data:${t};base64,${readFileSync(join(root, p)).toString('base64')}`;
const photo = (n) => b64(`apps/api/storage/uploads/categories/seed/cat-${n}-1200.webp`, 'image/webp');
const font = (n) => b64(`apps/web/public/fonts/${n}.woff2`, 'font/woff2');
const css = `@font-face{font-family:M;src:url(${font('mukta-deva-600')});unicode-range:U+0900-097F}@font-face{font-family:M;src:url(${font('mukta-latin-600')});unicode-range:U+0000-00FF,U+2013}*{margin:0;box-sizing:border-box}body{overflow:hidden}`;

const icon = `<style>${css}body{background:#166b3c;display:grid;place-items:center;height:100vh}b{font:700 236px/1 "DejaVu Sans",Verdana,sans-serif;color:#fff;letter-spacing:-6px;transform:translateX(-3px)}</style><b>FB</b>`;
const feature = `<style>${css}
body{height:100vh;background:#114f2f;font-family:M;color:#fff;display:flex}
.l{width:520px;padding:0 0 0 64px;display:flex;flex-direction:column;justify-content:center;gap:20px}
.l img{width:330px;margin:0 0 8px 0}h1{font-size:44px;line-height:1.3;font-weight:600}
.r{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:36px 48px 36px 12px}
.r i{border-radius:20px;background-size:cover;background-position:center;box-shadow:0 8px 24px #0006}</style>
<div class="l"><img src="${b64('apps/web/public/brand/wordmark-white.svg', 'image/svg+xml')}"><h1>गाँव का बाज़ार,<br>घर के दरवाज़े पर</h1></div>
<div class="r">${['fal-sabzi', 'kirana', 'mithai', 'kapde'].map((n) => `<i style="background-image:url(${photo(n)})"></i>`).join('')}</div>`;

(async () => {
  const b = await chromium.launch();
  for (const [file, html, width, height] of [['icon-512.png', icon, 512, 512], ['feature-1024x500.png', feature, 1024, 500]]) {
    const p = await b.newPage({ viewport: { width, height } });
    await p.setContent(html);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(root, 'docs/play', file) });
  }
  await b.close();
})();
