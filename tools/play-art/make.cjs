// node tools/play-art/make.cjs → the launcher icon in every size (apps/mobile), docs/play/icon-512.png and docs/play/feature-1024x500.png
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '../..');
const b64 = (p, t) => `data:${t};base64,${readFileSync(join(root, p)).toString('base64')}`;
const photo = (n) => b64(`apps/api/storage/uploads/categories/seed/cat-${n}-1200.webp`, 'image/webp');
const font = (n) => b64(`apps/web/public/fonts/${n}.woff2`, 'font/woff2');
const css = `@font-face{font-family:M;src:url(${font('mukta-deva-600')});unicode-range:U+0900-097F}@font-face{font-family:M;src:url(${font('mukta-latin-600')});unicode-range:U+0000-00FF,U+2013}*{margin:0;box-sizing:border-box}body{overflow:hidden}`;

// owner 31 Dec: the whole name on the icon, not "FB". `share` = how much of the picture's width the name takes.
// The site's own two words, bolder: on a phone they are 1 cm wide.
const words = [...readFileSync(join(root, 'apps/web/public/brand/wordmark.svg'), 'utf8').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
// Both lines run the full width and stand a third taller than on the site; the tail of the "p" stays clear of the second line.
const logo = `<svg viewBox="0 0 397 192" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#fff" stroke-linejoin="round"><path transform="translate(-7,96) scale(1,1.35)" stroke-width="7" d="${words[0]}"/><g fill="#f2dfac" stroke="#f2dfac"><path transform="translate(-6.8,194) scale(1.71,1.53)" stroke-width="4" d="${words[1]}"/></g></g></svg>`;
const mark = (share, { ground = '#114f2f', round = '0' } = {}) => `<style>*{margin:0}html,body{background:transparent}div{height:100vh;display:grid;place-items:center;background:${ground};border-radius:${round};overflow:hidden}svg{width:${share}%;overflow:visible}</style><div>${logo}</div>`;
const feature = `<style>${css}
body{height:100vh;background:#114f2f;font-family:M;color:#fff;display:flex}
.l{width:520px;padding:0 0 0 64px;display:flex;flex-direction:column;justify-content:center;gap:20px}
.l img{width:330px;margin:0 0 8px 0}h1{font-size:44px;line-height:1.3;font-weight:600}
.r{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:36px 48px 36px 12px}
.r i{border-radius:20px;background-size:cover;background-position:center;box-shadow:0 8px 24px #0006}</style>
<div class="l"><img src="${b64('apps/web/public/brand/wordmark-white.svg', 'image/svg+xml')}"><h1>गाँव का बाज़ार,<br>घर के दरवाज़े पर</h1></div>
<div class="r">${['fal-sabzi', 'kirana', 'mithai', 'kapde'].map((n) => `<i style="background-image:url(${photo(n)})"></i>`).join('')}</div>`;

const res = 'apps/mobile/android/app/src/main/res';
const pictures = [
  ['docs/play/icon-512.png', mark(88), 512, 512],
  ['docs/play/feature-1024x500.png', feature, 1024, 500],
  // Android cuts the adaptive picture to a circle 66 of 108 wide at its smallest: 56% keeps every letter inside
  ...Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }).flatMap(([d, k]) => [
    [`${res}/mipmap-${d}/ic_launcher_foreground.png`, mark(56, { ground: 'transparent' }), 108 * k, 108 * k],
    [`${res}/mipmap-${d}/ic_launcher.png`, mark(88, { round: '18%' }), 48 * k, 48 * k],
    [`${res}/mipmap-${d}/ic_launcher_round.png`, mark(84, { round: '50%' }), 48 * k, 48 * k],
  ]),
];

(async () => {
  const b = await chromium.launch();
  for (const [file, html, width, height] of pictures) {
    const p = await b.newPage({ viewport: { width, height } });
    await p.setContent(html);
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await p.screenshot({ path: join(root, file), omitBackground: true });
    await p.close();
  }
  await b.close();
})();
