/**
 * Design tokens — the ONE source for the website and the Android app.
 *
 * The web build turns this into CSS variables (`npm run build:tokens` → apps/web/src/styles/tokens.css)
 * and Tailwind colours; the app imports it directly. Change a value here and nowhere else.
 *
 * Look: classic and clean — page AND cards pure white (owner, 11 Dec 2026; was #F7F5F0 page), charcoal
 * text, muted green accents, primary #166B3C. On a white page a card is set apart by its line + shadow. Light only. Every text colour below is checked for
 * WCAG AA against the page and the card in test/design-tokens.test.js.
 *
 * Token NAMES are the ones every screen already uses (em-700, ink-2, paper …) so a value change
 * here never means editing screens.
 */

export const color = {
  // ── green: primary #166B3C and its ramp ───────────────────────────────────
  em950: '#0a2818',
  em900: '#0d3a21',
  em800: '#0f4a29', // pressed, dark green text
  band: '#134f2d', // header band / hero
  em700: '#166b3c', // PRIMARY
  em600: '#1d7a47', // hover (a step lighter)
  em500: '#2f8a56',
  em300: '#9cc8ad',
  em200: '#cfe4d7',
  em100: '#e6f0ea', // muted green accent background
  em50: '#f2f7f4',

  // ── gold: from the logo; badges and the logo only ─────────────────────────
  au800: '#6b5117', // gold text on the page (AA)
  au700: '#86661f',
  au600: '#a8843a',
  au500: '#cba954',
  au400: '#e2c578',
  au300: '#ecd598',
  au200: '#f2dfac',
  au100: '#f8eed2',
  au50: '#fcf7e8',

  // ── white + charcoal ───────────────────────────────────────────────────────────────────────────────────────────────────────
  paper: '#ffffff', // page — pure white (owner, 11 Dec 2026)
  paper2: '#f3f2ee', // quiet bands, skeletons, image wells
  card: '#ffffff',
  warm: '#fbf8f1', // the shops' line at the bottom of the screen (C264)
  line: '#e7e3da',
  line2: '#d5cfc2',
  ink: '#1f2421', // charcoal text
  ink2: '#4a514c',
  ink3: '#5e6560', // smallest meta text; still ≥ 4.5:1 on paper2
  night: '#141816', // footer

  // ── status ─────────────────────────────────────────────────────────────────
  danger: '#b3261e',
  warn: '#8a5a04',
  ok: '#1e7a45',
  info: '#1d6386',

  white: '#ffffff',
} as const;

export type ColorToken = keyof typeof color;

/** One radius family. */
export const radius = { sm: 10, md: 14, lg: 18, xl: 24, full: 999 } as const;

/** 4 px rhythm. */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

/** Type scale (px). 16 is the smallest size for anything a customer must read on the web; app body ≥ 14. */
export const fontSize = {
  xs: 12,
  sm: 13,
  base: 14,
  body: 16,
  lg: 18,
  xl: 20,
  xxl: 24,
  xxxl: 30,
  display: 36,
} as const;

/** Shadows as CSS (web). The app maps these to elevation in its own theme file. */
export const shadowCss = {
  1: '0 1px 1px rgba(20, 30, 24, 0.04), 0 2px 6px -3px rgba(20, 30, 24, 0.08)',
  2: '0 1px 2px rgba(20, 30, 24, 0.05), 0 10px 28px -16px rgba(20, 30, 24, 0.24)',
  3: '0 -10px 36px -10px rgba(15, 30, 22, 0.26)',
  gold: '0 0 0 1px rgba(203, 169, 84, 0.35), 0 8px 24px -12px rgba(107, 81, 23, 0.35)',
} as const;

export const layout = { headerH: 60, bagBarH: 72, tapTarget: 48, maxw: 1280 } as const;

/** Animation only on an action, never longer than this. */
export const motionMs = 150;

/**
 * Text/background pairs that must pass WCAG AA (4.5:1). The test computes each ratio, so a new
 * colour that fails is caught before it ships.
 */
export const CONTRAST_PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
  ['ink', 'paper'], ['ink', 'card'], ['ink2', 'paper'], ['ink2', 'card'],
  ['ink3', 'paper'], ['ink3', 'card'], ['ink3', 'paper2'],
  ['ink', 'warm'], ['em700', 'warm'],
  ['em700', 'paper'], ['em700', 'card'], ['em800', 'paper'], ['em800', 'em100'],
  ['white', 'em700'], ['white', 'em600'], ['white', 'band'], ['white', 'night'],
  ['au800', 'paper'], ['au800', 'au100'],
  ['danger', 'paper'], ['danger', 'card'], ['warn', 'paper'], ['warn', 'card'],
  ['ok', 'paper'], ['ok', 'card'], ['info', 'paper'], ['info', 'card'],
];

/** Kebab-case CSS variable name for a token: em700 → --em-700, paper2 → --paper-2. */
export function cssVarName(token: ColorToken): string {
  return '--' + token.replace(/([a-z])(\d)/, '$1-$2');
}
