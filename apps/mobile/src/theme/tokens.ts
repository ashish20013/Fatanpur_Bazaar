import { color as c, radius as sharedRadius, space as sharedSpace } from '@fb/shared-types';

/**
 * Design tokens for the app. VALUES come from packages/shared-types/src/design-tokens.ts — the one
 * source shared with fatanpurbazaar.com (the web build generates its CSS from the same file). Never put a
 * hex here: change it there, and both the site and the app follow.
 *
 * Look: page + cards pure white (owner, 11 Dec), charcoal text, muted green, primary #166B3C.
 */
export const colors = {
  // ── green ─────────────────────────────────────────────────────────────────
  em950: c.em950,
  em900: c.em900,
  em800: c.em800,
  band: c.band, // header band / hero (android colors.xml `band` must match — shared-types test)
  em700: c.em700, // PRIMARY
  em600: c.em600,
  em500: c.em500,
  em300: c.em300,
  em200: c.em200,
  em100: c.em100,
  em50: c.em50,

  // ── gold ──────────────────────────────────────────────────────────────────
  au800: c.au800,
  au700: c.au700,
  au600: c.au600,
  au500: c.au500,
  au400: c.au400,
  au300: c.au300,
  au200: c.au200,
  au100: c.au100,
  au50: c.au50,

  // ── whites + charcoal ─────────────────────────────────────────────────────
  paper: c.paper,
  paper2: c.paper2,
  card: c.card,
  warm: c.warm,
  line: c.line,
  line2: c.line2,
  ink: c.ink,
  ink2: c.ink2,
  ink3: c.ink3,
  night: c.night,

  danger: c.danger,
  warn: c.warn,
  ok: c.ok,
  info: c.info,

  white: c.white,

  // ── aliases kept so screens written against the old names keep compiling ──
  g950: c.em950,
  g900: c.em900,
  g800: c.em800,
  g700: c.em700,
  g600: c.em600,
  g500: c.em500,
  g200: c.em200,
  g100: c.em100,
  g50: c.em50,
  a700: c.au800,
  a600: c.au600,
  a100: c.au100,
  surface: c.paper,
} as const;

/** One radius family. Each step a little rounder than a plain box — site values exactly. */
export const radius = sharedRadius;

export const space = sharedSpace;

/**
 * The site's type scale (px). `body` is 16 and is the smallest size used for anything a
 * customer has to read — many of them are over 40 and reading Devanagari on a cheap screen.
 */
export const type = {
  xs: 12,
  sm: 13,
  base: 14, // meta text only
  body: 16,
  md: 16,
  lg: 18,
  xl: 20,
  xxl: 24,
  xxxl: 30,
  display: 36,
} as const;

/** Font files live in android/app/src/main/assets/fonts — Android resolves them by file name. */
export const font = {
  body: 'Mukta-Regular',
  bodySemi: 'Mukta-SemiBold',
  /** "FB Display" = Marcellus (Latin) + Tiro Devanagari Hindi, merged into one file. */
  display: 'FBDisplay-Regular',
} as const;

export const layout = {
  headerH: 60,
  bottomNavH: 58,
  bagBarH: 72,
  tapTarget: 48,
  maxw: 1280,
} as const;

/**
 * Two layers, like the site: a hairline contact shadow that anchors the card to the page and a
 * wide soft one that lifts it. React Native gives us one shadow per view, so these take the
 * lifting layer and lean on Android elevation for the contact.
 */
export const shadow1 = {
  elevation: 1,
  shadowColor: c.ink,
  shadowOpacity: 0.08,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
} as const;

export const shadow2 = {
  elevation: 3,
  shadowColor: c.ink,
  shadowOpacity: 0.16,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
} as const;

/** Gold ring used on medallions and the bag bar — `--sh-gold`. */
export const shadowGold = {
  elevation: 2,
  shadowColor: c.au800,
  shadowOpacity: 0.3,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
} as const;
