// Pictures of the feature categories (C177), made from the shop's own category photographs + drawings, so the rail looks like one set.
// node tools/category-art/make.cjs [slug] → apps/api/src/data/category-art/cat-<slug>-{320,600}.webp (the API puts them beside the other category pictures)
const { chromium } = require('playwright-core');
const sharp = require('sharp');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '../..');
const seed = join(root, 'apps/api/storage/uploads/categories/seed');
const out = join(root, 'apps/api/src/data/category-art');
const photo = (n) => `data:image/webp;base64,${readFileSync(join(seed, `cat-${n}-1200.webp`)).toString('base64')}`;
const font = (n) => `data:font/woff2;base64,${readFileSync(join(root, `apps/web/public/fonts/${n}.woff2`)).toString('base64')}`;
/** a square piece of a photograph, filling the picture */
const crop = (n, x, y, side) => `<image href="${photo(n)}" x="${(-x * 1200) / side}" y="${(-y * 1200) / side}" width="${(1200 * 1200) / side}" height="${(1200 * 1200) / side}"/>`;
const soft = 'filter="url(#sh)"';
/** the green stall, closer, with its inside cleared to a dark wooden back wall */
const stall = (inside) => `<g transform="translate(-125 -95) scale(1.21)">
  <image href="${photo('fast-food')}" width="1200" height="1200"/>
  <rect x="206" y="304" width="792" height="452" fill="url(#wood)"/>
  ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${206 + i * 113}" y="304" width="3" height="452" fill="#000" opacity=".28"/>`).join('')}
  <svg x="996" y="478" width="50" height="280" viewBox="996 285 50 185" preserveAspectRatio="none"><image href="${photo('fast-food')}" width="1200" height="1200"/></svg>
  <rect x="206" y="304" width="792" height="90" fill="url(#shade)"/>
  <ellipse cx="602" cy="560" rx="420" ry="240" fill="url(#lamp)"/>
  ${inside}
</g>`;
const slate = (x, y, w, lines, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot})" ${soft}>
  <rect width="${w}" height="${w * 0.78}" rx="14" fill="url(#frame)"/><rect x="${w * 0.06}" y="${w * 0.06}" width="${w * 0.88}" height="${w * 0.66}" rx="6" fill="#20322b"/>
  ${lines.map((l) => `<text x="${w / 2}" y="${w * l.y}" text-anchor="middle" font-size="${w * l.s}" font-weight="600" fill="${l.c ?? '#fffaf0'}">${l.t}</text>`).join('')}</g>`;
const trend = (x, y, w, c) => `<polyline points="${x},${y} ${x + w * 0.3},${y - w * 0.1} ${x + w * 0.52},${y - w * 0.02} ${x + w * 0.92},${y - w * 0.27}" fill="none" stroke="${c}" stroke-width="${w * 0.055}" stroke-linecap="round" stroke-linejoin="round"/>`;

const pics = {
  list: stall(`
    <g transform="translate(300 318) rotate(-4)" ${soft}><rect width="330" height="430" rx="16" fill="#fffdf6"/><rect width="330" height="62" rx="16" fill="#c0392b"/><rect y="40" width="330" height="22" fill="#c0392b"/>
      ${[40, 90, 140, 190, 240, 290].map((x) => `<circle cx="${x}" cy="30" r="9" fill="#7c1f15"/><rect x="${x - 4}" y="-20" width="8" height="48" rx="4" fill="#cfd4d6"/>`).join('')}
      ${[118, 188, 258, 328].map((y, i) => `<path d="M34 ${y} l14 15 l28 -32" fill="none" stroke="#1a7f45" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" opacity="${i === 3 ? 0.25 : 1}"/><rect x="100" y="${y - 12}" width="${[185, 150, 170, 120][i]}" height="17" rx="8" fill="#8b8576"/>`).join('')}</g>
    <g transform="translate(790 330)" ${soft}><rect x="-88" y="0" width="176" height="272" rx="88" fill="url(#gold)"/>${[70, 110, 150, 190].map((y) => `<rect x="-52" y="${y}" width="104" height="12" rx="6" fill="#7a5a12" opacity=".55"/>`).join('')}
      <path d="M-128 170 a128 128 0 0 0 256 0" fill="none" stroke="#f6e7bd" stroke-width="22" stroke-linecap="round"/><rect x="-11" y="296" width="22" height="90" fill="#f6e7bd"/><rect x="-80" y="376" width="160" height="26" rx="13" fill="#f6e7bd"/></g>`),
  'bada-order': `${crop('patakha', 330, 590, 610)}<g transform="translate(0 -14)"><svg x="0" y="0" width="1200" height="330" viewBox="120 150 960 264" preserveAspectRatio="xMidYMin slice"><image href="${photo('patakha')}" width="1200" height="1200"/></svg></g><rect y="230" width="1200" height="110" fill="url(#fade)"/>
    <g transform="translate(70 770)" ${soft}><rect width="270" height="220" rx="12" fill="#a61c28"/><rect y="-46" x="-14" width="298" height="72" rx="12" fill="#c62734"/><rect x="112" y="-46" width="46" height="266" fill="url(#gold)"/><path d="M135 -46 C60 -150 -10 -90 70 -50 Z M135 -46 C210 -150 280 -90 200 -50 Z" fill="url(#gold)"/></g>`,
  sawari: crop('bhada-gadi', 640, 440, 560),
  // a doctor at his desk, stethoscope round the neck — drawn here, nobody's photograph
  'video-doctor': `<defs>
      <linearGradient id="dw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfeee6"/><stop offset="1" stop-color="#bfdccb"/></linearGradient>
      <linearGradient id="sk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d79b6c"/><stop offset="1" stop-color="#b87847"/></linearGradient>
      <linearGradient id="ct" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dbe4e6"/></linearGradient>
      <linearGradient id="dk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9793f"/><stop offset="1" stop-color="#7d4c22"/></linearGradient></defs>
    <rect width="1200" height="1200" fill="url(#dw)"/>
    <g ${soft}><rect x="70" y="120" width="250" height="300" rx="16" fill="#fff"/><rect x="92" y="142" width="206" height="256" rx="8" fill="#eaf5ef"/><path d="M195 200 v110 M140 255 h110" stroke="#166b3c" stroke-width="38" stroke-linecap="round"/><rect x="130" y="350" width="130" height="16" rx="8" fill="#9fb8ab"/></g>
    <g ${soft}><rect x="880" y="330" width="270" height="22" rx="6" fill="#8a5a2c"/>${[['#1d5d8f', 0, 110], ['#c0392b', 46, 130], ['#2c7a4b', 92, 98], ['#d79a1e', 138, 122]].map(([c, x, h]) => `<rect x="${900 + x}" y="${330 - h}" width="38" height="${h}" rx="5" fill="${c}"/>`).join('')}<path d="M1092 330 h44 l8 -46 h-60z" fill="#a9562c"/><path d="M1114 288 C1080 250 1086 210 1104 190 C1112 220 1120 240 1114 288 M1114 288 C1150 256 1156 226 1142 204 C1122 226 1112 250 1114 288" fill="#2c7a4b"/></g>
    <g ${soft}>
      <path d="M250 1010 C250 800 330 720 470 690 L730 690 C870 720 950 800 950 1010 z" fill="url(#ct)"/>
      <path d="M520 680 L600 800 L680 680 L700 1010 H500 z" fill="#2f7ab4"/><path d="M582 770 h36 l16 190 l-34 44 l-34 -44z" fill="#173f63"/><path d="M576 742 h48 l-8 44 h-32z" fill="#1d4f7c"/>
      <path d="M516 676 L470 700 L520 880 L600 1010 L500 1010 L440 720z M684 676 L730 700 L680 880 L600 1010 L700 1010 L760 720z" fill="#fff"/>
      <path d="M470 700 L528 870 L506 890 L574 1010 M730 700 L672 870 L694 890 L626 1010" fill="none" stroke="#b7c5c9" stroke-width="6" stroke-linejoin="round"/>
      <path d="M534 590 h132 v96 q-66 62 -132 0z" fill="#b87847"/>
    </g>
    <ellipse cx="452" cy="470" rx="26" ry="42" fill="#c48552"/><ellipse cx="748" cy="470" rx="26" ry="42" fill="#b87847"/>
    <path d="M462 420 C456 300 520 250 600 250 C684 250 744 300 738 420 C740 560 680 648 600 648 C520 648 460 560 462 420z" fill="url(#sk)"/>
    <path d="M452 440 C430 280 500 196 610 200 C730 200 776 290 748 440 C738 388 722 356 690 336 C620 352 560 344 510 326 C480 350 462 390 452 440z" fill="#221a17"/>
    <path d="M512 326 C560 344 620 352 690 336" fill="none" stroke="#3b2f2a" stroke-width="6"/>
    <path d="M500 418 q36 -22 70 -4 M630 414 q36 -18 70 4" fill="none" stroke="#221a17" stroke-width="12" stroke-linecap="round"/>
    <ellipse cx="536" cy="456" rx="24" ry="15" fill="#fff"/><ellipse cx="664" cy="456" rx="24" ry="15" fill="#fff"/><circle cx="538" cy="457" r="13" fill="#2a1a12"/><circle cx="662" cy="457" r="13" fill="#2a1a12"/><circle cx="542" cy="452" r="4" fill="#fff"/><circle cx="666" cy="452" r="4" fill="#fff"/>
    <rect x="492" y="428" width="88" height="60" rx="24" fill="none" stroke="#2b2b2b" stroke-width="7"/><rect x="620" y="428" width="88" height="60" rx="24" fill="none" stroke="#2b2b2b" stroke-width="7"/><path d="M580 452 q20 -12 40 0" fill="none" stroke="#2b2b2b" stroke-width="7"/>
    <path d="M600 470 C592 506 584 520 594 530 q12 6 22 -2" fill="none" stroke="#9c6236" stroke-width="7" stroke-linecap="round"/>
    <path d="M544 562 q56 -20 112 0" fill="none" stroke="#221a17" stroke-width="17" stroke-linecap="round"/>
    <path d="M552 580 q48 44 96 0 z" fill="#fff" stroke="#8f3f33" stroke-width="7" stroke-linejoin="round"/>
    <g fill="none" stroke-linecap="round" ${soft}><path d="M498 640 C450 700 470 830 520 880 C552 912 560 930 560 958" stroke="#1f2a30" stroke-width="19"/><path d="M702 640 C750 700 736 790 706 846" stroke="#1f2a30" stroke-width="19"/><path d="M498 640 C450 700 470 830 520 880 C552 912 560 930 560 958" stroke="#55666e" stroke-width="5"/></g>
    <circle cx="704" cy="872" r="40" fill="url(#silver)" stroke="#6d7a80" stroke-width="8"/><circle cx="704" cy="872" r="18" fill="#e9eff1"/><rect x="544" y="950" width="32" height="30" rx="8" fill="#8f9a9f"/>
    <g ${soft}><rect x="0" y="1000" width="1200" height="200" fill="url(#dk)"/><rect x="0" y="1000" width="1200" height="18" fill="#d49a5c"/></g>
    <g ${soft}><path d="M250 1000 C262 930 330 900 420 920 L520 958 C548 972 540 1000 512 1000z" fill="url(#ct)"/><path d="M500 952 q52 -6 72 24 q10 26 -20 26 h-60z" fill="url(#sk)"/></g>
    <g ${soft}><rect x="772" y="818" width="330" height="210" rx="16" fill="#2b3438"/><rect x="788" y="834" width="298" height="178" rx="8" fill="#166b3c"/><rect x="846" y="886" width="110" height="78" rx="16" fill="#fff"/><path d="M968 912 l52 -26 v78 l-52 -26z" fill="#fff"/><path d="M740 1028 h394 l26 34 h-446z" fill="#aab4b8"/></g>
    <g ${soft}><rect x="70" y="1030" width="230" height="130" rx="8" fill="#fffdf6" transform="rotate(-6 180 1090)"/><path d="M100 1082 l150 -16 M104 1112 l120 -12" stroke="#8b8576" stroke-width="9" stroke-linecap="round"/><path d="M300 1140 L430 1064" stroke="#1d5d8f" stroke-width="16" stroke-linecap="round"/></g>`,
  doctors: `${crop('doctor-consult', 440, 330, 640)}<g transform="scale(1.875) translate(-440 -330)"><rect x="488" y="418" width="224" height="146" rx="8" fill="#0e5a86"/><rect x="496" y="426" width="208" height="130" rx="6" fill="#e9f6fb"/>
      <rect x="546" y="452" width="78" height="62" rx="12" fill="#166b3c"/><path d="M630 474 l30 -18 v54 l-30 -18z" fill="#166b3c"/><path d="M585 464 v38 M566 483 h38" stroke="#fff" stroke-width="10" stroke-linecap="round"/><circle cx="600" cy="538" r="7" fill="#d23b2f"/><rect x="560" y="534" width="30" height="8" rx="4" fill="#9db7c2"/></g>`,
  school: stall(`
    <g transform="translate(262 316)" ${soft}><rect width="680" height="290" rx="12" fill="url(#frame)"/><rect x="20" y="20" width="640" height="250" rx="6" fill="#1f4a39"/>
      <text x="340" y="118" text-anchor="middle" font-size="104" font-weight="600" fill="#fffdf4">अ आ इ ई</text><text x="270" y="222" text-anchor="middle" font-size="86" font-weight="600" fill="#f7dc8a">A B C  1 2 3</text></g>
    ${[['#b5322b', 300], ['#1d5d8f', 268], ['#d79a1e', 288], ['#2c7a4b', 256]].map(([c, w], i) => `<g ${soft}><rect x="${262 + i * 9}" y="${722 - i * 34}" width="${w}" height="32" rx="6" fill="${c}"/><rect x="${274 + i * 9}" y="${728 - i * 34}" width="${w - 12}" height="20" fill="#fbf5e4"/><rect x="${262 + i * 9}" y="${722 - i * 34}" width="26" height="32" rx="6" fill="${c}"/></g>`).join('')}
    <g ${soft}><rect x="770" y="640" width="96" height="116" rx="10" fill="#2f6f9f"/>${[['#e2b23c', -12], ['#c0392b', 0], ['#2c7a4b', 12]].map(([c, r], i) => `<g transform="translate(${794 + i * 25} 640) rotate(${r})"><rect x="-8" y="-104" width="16" height="110" fill="${c}"/><path d="M-8 -104 L0 -130 L8 -104z" fill="#f2d5a7"/></g>`).join('')}</g>`),
  // tools hung on the back wall of the stall: hammer, trowel, pliers, sickle, a bulb, bricks in front
  sevayen: stall(`
    <g transform="translate(300 352) rotate(-10)" ${soft}><rect x="-13" y="24" width="26" height="286" rx="12" fill="#b9793a"/><rect x="-13" y="24" width="9" height="286" rx="4" fill="#d79a58"/><path d="M-62 20 h96 c26 0 40 10 52 32 h-30 c-8 -4 -14 -4 -22 -4 h-96z" fill="url(#silver)"/><rect x="-70" y="14" width="22" height="46" rx="6" fill="#9aa5aa"/></g>
    <g transform="translate(440 330) rotate(6)" ${soft}><path d="M0 0 L62 150 Q0 192 -62 150z" fill="url(#silver)"/><path d="M0 0 L0 172 Q-34 170 -62 150z" fill="#fff" opacity=".35"/><rect x="-8" y="-6" width="16" height="30" rx="6" fill="#7b868b" transform="translate(0 176)"/><rect x="-17" y="200" width="34" height="112" rx="16" fill="#b5322b"/><rect x="-17" y="200" width="11" height="112" rx="6" fill="#d9584f"/></g>
    <g transform="translate(580 330)" ${soft}><path d="M-14 0 C-40 34 -38 74 -10 96 L-46 286 q-2 18 14 20 q14 1 18 -14 L14 108 z" fill="#1d5d8f"/><path d="M14 0 C40 34 38 74 10 96 L46 286 q2 18 -14 20 q-14 1 -18 -14 L-14 108 z" fill="#2f7ab4"/><path d="M-14 0 C-40 34 -38 74 -10 96 h20 C38 74 40 34 14 0 L4 58 h-8z" fill="url(#silver)"/><circle cy="96" r="13" fill="#6c777c"/></g>
    <g transform="translate(742 356)" ${soft}><path d="M-60 40 C-52 -46 74 -60 104 40 C116 90 96 132 70 150 C92 96 74 26 18 22 C-14 20 -34 44 -36 66z" fill="url(#silver)"/><rect x="-62" y="56" width="30" height="150" rx="14" fill="#8a5426" transform="rotate(8 -48 130)"/></g>
    <g transform="translate(922 306) scale(.82)" ${soft}><path d="M0 0 v36" stroke="#1a1a1a" stroke-width="8"/><rect x="-20" y="34" width="40" height="38" rx="8" fill="#c9a34a"/><circle cy="118" r="52" fill="#fff3bd"/><circle cy="118" r="84" fill="#ffe27a" opacity=".28"/><path d="M-14 118 l14 -20 l14 20 l-14 18z" fill="none" stroke="#e59a1c" stroke-width="6"/></g>
    ${[[0, 0], [1, 0], [2, 0], [0.5, 1], [1.5, 1], [1, 2]].map(([x, y]) => `<g ${soft}><rect x="${650 + x * 108}" y="${712 - y * 48}" width="103" height="44" rx="5" fill="#b4532f"/><rect x="${650 + x * 108}" y="${712 - y * 48}" width="103" height="11" rx="5" fill="#cf7148"/></g>`).join('')}`),
  plans: `${crop('fal-sabzi', 150, 620, 480)}<g transform="translate(560 70) rotate(4)" ${soft}><rect width="540" height="500" rx="26" fill="#fffdf6"/><path d="M0 26 a26 26 0 0 1 26 -26 h488 a26 26 0 0 1 26 26 v104 h-540z" fill="#166b3c"/>${[120, 270, 420].map((x) => `<rect x="${x - 9}" y="-34" width="18" height="78" rx="9" fill="#d9c27c"/>`).join('')}
      ${[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => `<rect x="${44 + c * 118}" y="${164 + r * 106}" width="96" height="84" rx="14" fill="${r === 2 && c > 1 ? '#efe9d8' : '#dcefe2'}"/>${r === 2 && c > 1 ? '' : `<path d="M${68 + c * 118} ${208 + r * 106} l17 18 l32 -37" fill="none" stroke="#166b3c" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`}`)).join('')}</g>`,
  'bhav-kheti': `${crop('beej-bhandar', 150, 640, 500)}${slate(610, 60, 540, [{ t: 'खेती के भाव', y: 0.26, s: 0.135 }, { t: '₹', y: 0.62, s: 0.36, c: '#f7dc8a' }], 3)}`,
  'bhav-mandi': `${crop('kirana', 150, 640, 500)}${slate(300, 50, 620, [{ t: 'मंडी भाव', y: 0.25, s: 0.15 }], -2)}<g transform="translate(300 50) rotate(-2)">${trend(80, 420, 400, '#8fe0a8')}<text x="505" y="430" font-size="150" font-weight="600" fill="#f7dc8a">₹</text></g>`,
  'bhav-sona-chandi': stall(`
    <g ${soft}><path d="M390 330 h320 l70 420 h-460z" fill="#5a1230"/><path d="M410 344 h280 l60 392 h-400z" fill="#741b40"/></g>
    <path d="M440 372 C450 640 650 640 660 372" fill="none" stroke="#6b4a08" stroke-width="30" opacity=".35" transform="translate(6 10)"/>
    <path d="M440 372 C450 640 650 640 660 372" fill="none" stroke="url(#gold)" stroke-width="26" stroke-linecap="round" stroke-dasharray="1 31"/><path d="M462 372 C472 590 628 590 638 372" fill="none" stroke="url(#gold)" stroke-width="12"/>
    <g ${soft}><path d="M550 560 l52 62 l-52 78 l-52 -78z" fill="url(#gold)"/><circle cx="550" cy="624" r="20" fill="#b3122f"/>${[-86, 86].map((d) => `<circle cx="${550 + d}" cy="${566 - 0}" r="20" fill="url(#gold)"/>`).join('')}</g>
    ${[0, 1, 2, 3].map((i) => `<g ${soft}><ellipse cx="850" cy="${738 - i * 27}" rx="82" ry="25" fill="#a77a1c"/><ellipse cx="850" cy="${729 - i * 27}" rx="82" ry="25" fill="url(#gold)"/></g>`).join('')}
    <g ${soft}><ellipse cx="850" cy="560" rx="86" ry="82" fill="url(#silver)"/><ellipse cx="850" cy="560" rx="64" ry="60" fill="none" stroke="#8d979c" stroke-width="6"/><text x="850" y="592" text-anchor="middle" font-size="90" font-weight="600" fill="#69747a">₹</text></g>`),
};
const defs = `<defs><filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="12" stdDeviation="13" flood-color="#1c1208" flood-opacity=".5"/></filter>
  <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2413"/><stop offset="1" stop-color="#6d4726"/></linearGradient><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
  <radialGradient id="lamp"><stop offset="0" stop-color="#ffd48a" stop-opacity=".5"/><stop offset="1" stop-color="#ffd48a" stop-opacity="0"/></radialGradient><linearGradient id="frame" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b98348"/><stop offset="1" stop-color="#7a4f25"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".45" stop-color="#e3b341"/><stop offset="1" stop-color="#a9781a"/></linearGradient><linearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#cdd5d9"/><stop offset="1" stop-color="#8f9a9f"/></linearGradient>
  <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#20140c" stop-opacity=".75"/><stop offset="1" stop-color="#20140c" stop-opacity="0"/></linearGradient></defs>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 1200 } });
  for (const [slug, art] of Object.entries(pics)) {
    if (process.argv[2] && process.argv[2] !== slug) continue;
    await p.setContent(`<style>@font-face{font-family:M;src:url(${font('mukta-deva-600')});unicode-range:U+0900-097F,U+20B9}@font-face{font-family:M;src:url(${font('mukta-latin-600')});unicode-range:U+0000-00FF}body{margin:0}text{font-family:M}</style><svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">${defs}${art}</svg>`);
    await p.evaluate(() => document.fonts.ready);
    const png = await p.screenshot();
    for (const w of [320, 600]) writeFileSync(join(out, `cat-${slug}-${w}.webp`), await sharp(png).resize(w, w).webp({ quality: w === 320 ? 72 : 80 }).toBuffer());
  }
  await b.close();
})();
