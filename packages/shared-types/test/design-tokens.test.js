// Design tokens: one source, AA contrast, and the web/app copies stay generated from it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const t = require('../dist');

const ROOT = join(__dirname, '../../..');

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('TOKENS-01 owner colours: page + card pure white (11 Dec), primary #166B3C', () => {
  assert.equal(t.color.paper, '#ffffff');
  assert.equal(t.color.card, '#ffffff');
  assert.equal(t.color.em700, '#166b3c');
});

test('TOKENS-02 every text/background pair passes WCAG AA (4.5:1)', () => {
  for (const [fg, bg] of t.CONTRAST_PAIRS) {
    const r = ratio(t.color[fg], t.color[bg]);
    assert.ok(r >= 4.5, `${fg} on ${bg} = ${r.toFixed(2)}:1`);
  }
});

test('TOKENS-03 every colour is a 6-digit lowercase hex', () => {
  for (const [k, v] of Object.entries(t.color)) assert.match(v, /^#[0-9a-f]{6}$/, k);
});

test('TOKENS-04 web tokens.css is generated from this file (run npm run build:tokens)', () => {
  const css = readFileSync(join(ROOT, 'apps/web/src/styles/tokens.css'), 'utf8');
  for (const [k, v] of Object.entries(t.color)) {
    assert.ok(css.includes(`${t.cssVarName(k)}: ${v};`), `${t.cssVarName(k)} missing or stale in tokens.css`);
  }
});

test('TOKENS-05 Android colors.xml (status bar, splash, window) matches the tokens', () => {
  const xml = readFileSync(join(ROOT, 'apps/mobile/android/app/src/main/res/values/colors.xml'), 'utf8');
  const get = (n) => (xml.match(new RegExp(`<color name="${n}">(#[0-9a-fA-F]{6})</color>`)) || [])[1]?.toLowerCase();
  for (const [name, token] of [['band', 'band'], ['primary', 'em700'], ['primary_dark', 'em800'], ['surface', 'paper'], ['card', 'card'], ['ink', 'ink'], ['danger', 'danger']]) {
    assert.equal(get(name), t.color[token], `colors.xml ${name}`);
  }
});

test('TOKENS-06 cssVarName: em700 → --em-700, paper2 → --paper-2, ink → --ink', () => {
  assert.equal(t.cssVarName('em700'), '--em-700');
  assert.equal(t.cssVarName('paper2'), '--paper-2');
  assert.equal(t.cssVarName('ink'), '--ink');
  assert.equal(t.cssVarName('line2'), '--line-2');
});

test('TEXT-01 applyNamespaceOverrides: replaces only existing plain-text lines, never a function, never the base', () => {
  const base = { title: 'थैला', nested: { a: 'x' }, fn: (n) => `${n}` };
  const out = t.applyNamespaceOverrides(base, 'bag', 'hi', [
    { key: 'bag.title', lang: 'hi', text: 'झोला' },
    { key: 'bag.nested.a', lang: 'hi', text: 'y' },
    { key: 'bag.fn', lang: 'hi', text: 'nope' },
    { key: 'bag.missing.deep', lang: 'hi', text: 'nope' },
    { key: 'bag.title', lang: 'en', text: 'Bag' },
    { key: 'cart.title', lang: 'hi', text: 'other ns' },
  ]);
  assert.equal(out.title, 'झोला');
  assert.equal(out.nested.a, 'y');
  assert.equal(typeof out.fn, 'function');
  assert.equal(base.title, 'थैला', 'base untouched');
  assert.equal(base.nested.a, 'x', 'base nested untouched');
  assert.equal(t.applyNamespaceOverrides(base, 'bag', 'hi', []), base, 'no overrides → same object');
});
